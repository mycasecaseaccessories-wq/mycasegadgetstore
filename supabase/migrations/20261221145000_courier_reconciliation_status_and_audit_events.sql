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
      WHEN coalesce(br.bank_received,0)=0 AND coalesce(rm.remitted_amount,0)>0 THEN 'awaiting_bank_confirmation'
      WHEN coalesce(br.bank_received,0)>0 AND coalesce(br.bank_received,0)<coalesce(rm.remitted_amount,0) THEN 'partial_bank_receipt'
      WHEN coalesce(rm.remitted_amount,0)>0 AND coalesce(rm.remitted_amount,0)<round(st.amount-st.courier_fee_deducted-st.other_approved_deductions,2) THEN 'short_payment'
      WHEN coalesce(br.bank_received,0)>0 THEN 'partial'
      ELSE 'pending' END AS financial_status
FROM public.delivery_shipments s
LEFT JOIN LATERAL (
 SELECT x.* FROM public.delivery_cod_settlements x WHERE x.shipment_id=s.id AND x.status IN ('collected','remitted','reconciled')
 ORDER BY x.created_at DESC LIMIT 1
) st ON true
LEFT JOIN LATERAL (
 SELECT sum(a.amount) AS remitted_amount FROM public.courier_remittance_allocations a WHERE a.shipment_id=s.id AND a.status='active'
) rm ON true
LEFT JOIN LATERAL (
 SELECT sum(a.amount) AS bank_received FROM public.courier_bank_receipt_allocations a
 JOIN public.courier_bank_receipts b ON b.id=a.bank_receipt_id AND b.status='verified'
 WHERE a.remittance_allocation_id IN (SELECT ra.id FROM public.courier_remittance_allocations ra WHERE ra.shipment_id=s.id AND ra.status='active')
 AND a.status='active'
) br ON true;
GRANT SELECT ON public.courier_shipment_reconciliation TO authenticated;
CREATE OR REPLACE FUNCTION public.log_courier_financial_record()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE entity text; details jsonb;
BEGIN
 IF TG_TABLE_NAME='courier_remittances' THEN
   entity:='remittance';
   details:=jsonb_build_object('courier_id',NEW.courier_id,'amount',NEW.amount,'currency_code',NEW.currency_code,'transfer_reference',NEW.transfer_reference,'transfer_date',NEW.transfer_date);
 ELSE
   entity:='bank_receipt';
   details:=jsonb_build_object('amount',NEW.amount,'currency_code',NEW.currency_code,'transaction_reference',NEW.transaction_reference,'received_at',NEW.received_at,'status',NEW.status);
 END IF;
 INSERT INTO public.courier_financial_events(entity_type,entity_id,action,details)
 VALUES(entity,NEW.id,CASE WHEN entity='remittance' THEN 'remittance_recorded' ELSE 'bank_receipt_recorded' END,details);
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_log_courier_remittance ON public.courier_remittances;
CREATE TRIGGER trg_log_courier_remittance AFTER INSERT ON public.courier_remittances FOR EACH ROW EXECUTE FUNCTION public.log_courier_financial_record();
DROP TRIGGER IF EXISTS trg_log_courier_bank_receipt ON public.courier_bank_receipts;
CREATE TRIGGER trg_log_courier_bank_receipt AFTER INSERT ON public.courier_bank_receipts FOR EACH ROW EXECUTE FUNCTION public.log_courier_financial_record();
REVOKE ALL ON FUNCTION public.log_courier_financial_record() FROM PUBLIC;
NOTIFY pgrst,'reload schema';