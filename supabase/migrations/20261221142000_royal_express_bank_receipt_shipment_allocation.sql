ALTER TABLE public.courier_bank_receipt_allocations
 ADD COLUMN IF NOT EXISTS remittance_allocation_id uuid
 REFERENCES public.courier_remittance_allocations(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS courier_bank_receipt_allocations_remit_alloc_idx
 ON public.courier_bank_receipt_allocations(remittance_allocation_id,created_at DESC);

CREATE OR REPLACE FUNCTION public.allocate_courier_bank_receipt_to_shipment(
 p_bank_receipt_id uuid,p_remittance_allocation_id uuid,p_amount numeric,p_note text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE b public.courier_bank_receipts%ROWTYPE; a public.courier_remittance_allocations%ROWTYPE;
 r public.courier_remittances%ROWTYPE; used_bank numeric; used_alloc numeric; aid uuid;
BEGIN
 IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Bank allocation must be greater than zero'; END IF;
 SELECT * INTO b FROM public.courier_bank_receipts WHERE id=p_bank_receipt_id FOR UPDATE;
 IF NOT FOUND OR b.status <> 'verified' THEN RAISE EXCEPTION 'Verified bank receipt not found or access denied'; END IF;
 SELECT * INTO a FROM public.courier_remittance_allocations WHERE id=p_remittance_allocation_id FOR UPDATE;
 IF NOT FOUND OR a.status <> 'active' THEN RAISE EXCEPTION 'Active shipment remittance allocation not found or access denied'; END IF;
 SELECT * INTO r FROM public.courier_remittances WHERE id=a.remittance_id FOR UPDATE;
 IF NOT FOUND OR r.status <> 'recorded' THEN RAISE EXCEPTION 'Active remittance not found or access denied'; END IF;
 IF b.currency_code <> r.currency_code THEN RAISE EXCEPTION 'Currency mismatch between bank receipt and remittance'; END IF;
 SELECT coalesce(sum(amount),0) INTO used_bank FROM public.courier_bank_receipt_allocations
 WHERE bank_receipt_id=p_bank_receipt_id AND status='active';
 SELECT coalesce(sum(amount),0) INTO used_alloc FROM public.courier_bank_receipt_allocations
 WHERE remittance_allocation_id=p_remittance_allocation_id AND status='active';
 IF used_bank + p_amount > b.amount THEN RAISE EXCEPTION 'Allocation exceeds bank receipt available amount'; END IF;
 IF used_alloc + p_amount > a.amount THEN RAISE EXCEPTION 'Allocation exceeds shipment remittance amount'; END IF;
 INSERT INTO public.courier_bank_receipt_allocations(bank_receipt_id,remittance_id,remittance_allocation_id,amount,note)
 VALUES(p_bank_receipt_id,r.id,p_remittance_allocation_id,p_amount,nullif(btrim(p_note),'')) RETURNING id INTO aid;
 INSERT INTO public.courier_financial_events(entity_type,entity_id,action,details)
 VALUES('bank_receipt_allocation',aid,'allocated_to_shipment',jsonb_build_object(
  'bank_receipt_id',p_bank_receipt_id,'remittance_id',r.id,'remittance_allocation_id',p_remittance_allocation_id,'shipment_id',a.shipment_id,'amount',p_amount));
 RETURN aid;
END $$;
REVOKE ALL ON FUNCTION public.allocate_courier_bank_receipt_to_shipment(uuid,uuid,numeric,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.allocate_courier_bank_receipt_to_shipment(uuid,uuid,numeric,text) TO authenticated;
CREATE OR REPLACE VIEW public.courier_shipment_reconciliation
WITH (security_invoker=true) AS
SELECT s.id AS shipment_id,s.order_id,s.courier_id,s.tracking_number,s.status AS delivery_status,
 st.id AS cod_settlement_id,st.amount AS cod_collected,st.courier_fee_deducted AS delivery_fee_deducted,st.other_approved_deductions,
 round(st.amount-st.courier_fee_deducted-st.other_approved_deductions,2)::numeric(14,2) AS expected_net_remittance,
 coalesce(rm.remitted_amount,0)::numeric(14,2) AS royal_reported_remittance,
 coalesce(br.bank_received,0)::numeric(14,2) AS verified_bank_received,
 greatest(round(st.amount-st.courier_fee_deducted-st.other_approved_deductions,2)-coalesce(rm.remitted_amount,0),0)::numeric(14,2) AS remittance_outstanding,
 greatest(round(st.amount-st.courier_fee_deducted-st.other_approved_deductions,2)-coalesce(br.bank_received,0),0)::numeric(14,2) AS bank_outstanding,
 CASE WHEN st.id IS NULL THEN 'no_cod_collection'
      WHEN coalesce(br.bank_received,0)=round(st.amount-st.courier_fee_deducted-st.other_approved_deductions,2) THEN 'fully_reconciled'
      WHEN coalesce(br.bank_received,0)>round(st.amount-st.courier_fee_deducted-st.other_approved_deductions,2) THEN 'overpayment_review'
      WHEN coalesce(br.bank_received,0)>0 THEN 'partial'
      WHEN coalesce(rm.remitted_amount,0)>0 THEN 'awaiting_bank_confirmation'
      ELSE 'pending' END AS financial_status
FROM public.delivery_shipments s
LEFT JOIN LATERAL (
 SELECT x.* FROM public.delivery_cod_settlements x
 WHERE x.shipment_id=s.id AND x.status IN ('collected','remitted','reconciled')
 ORDER BY x.created_at DESC LIMIT 1
) st ON true
LEFT JOIN LATERAL (
 SELECT sum(a.amount) AS remitted_amount FROM public.courier_remittance_allocations a
 WHERE a.shipment_id=s.id AND a.status='active'
) rm ON true
LEFT JOIN LATERAL (
 SELECT sum(a.amount) AS bank_received FROM public.courier_bank_receipt_allocations a
 JOIN public.courier_bank_receipts b ON b.id=a.bank_receipt_id AND b.status='verified'
 WHERE a.remittance_allocation_id IN (
   SELECT ra.id FROM public.courier_remittance_allocations ra
   WHERE ra.shipment_id=s.id AND ra.status='active'
 ) AND a.status='active'
) br ON true;
GRANT SELECT ON public.courier_shipment_reconciliation TO authenticated;
NOTIFY pgrst,'reload schema';