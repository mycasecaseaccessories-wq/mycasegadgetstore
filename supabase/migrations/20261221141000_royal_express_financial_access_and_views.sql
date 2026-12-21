DROP POLICY IF EXISTS "courier remittance allocations staff insert" ON public.courier_remittance_allocations;
CREATE POLICY "courier remittance allocations staff insert" ON public.courier_remittance_allocations
 FOR INSERT TO authenticated
 WITH CHECK (private.has_role((select auth.uid()),'admin'::app_role) OR private.has_role((select auth.uid()),'staff'::app_role));
DROP POLICY IF EXISTS "courier bank receipt allocations staff insert" ON public.courier_bank_receipt_allocations;
CREATE POLICY "courier bank receipt allocations staff insert" ON public.courier_bank_receipt_allocations
 FOR INSERT TO authenticated
 WITH CHECK (private.has_role((select auth.uid()),'admin'::app_role) OR private.has_role((select auth.uid()),'staff'::app_role));
DROP POLICY IF EXISTS "courier financial events staff insert" ON public.courier_financial_events;
CREATE POLICY "courier financial events staff insert" ON public.courier_financial_events
 FOR INSERT TO authenticated
 WITH CHECK (
   (private.has_role((select auth.uid()),'admin'::app_role) OR private.has_role((select auth.uid()),'staff'::app_role))
   AND actor_id = (select auth.uid())
 );
GRANT INSERT ON public.courier_remittance_allocations,courier_bank_receipt_allocations,courier_financial_events TO authenticated;

CREATE OR REPLACE VIEW public.courier_shipment_reconciliation
WITH (security_invoker=true) AS
SELECT s.id AS shipment_id,s.order_id,s.courier_id,s.tracking_number,s.status AS delivery_status,
 st.id AS cod_settlement_id,st.amount AS cod_collected,
 st.courier_fee_deducted AS delivery_fee_deducted,st.other_approved_deductions,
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