CREATE OR REPLACE VIEW public.courier_bank_receipt_reconciliation
WITH (security_invoker=true) AS
SELECT b.id,b.bank_account_name,b.bank_account_reference,b.transaction_reference,b.received_at,b.amount,b.currency_code,b.status,
 coalesce(a.allocated_amount,0)::numeric(14,2) AS allocated_amount,
 greatest(b.amount-coalesce(a.allocated_amount,0),0)::numeric(14,2) AS unmatched_amount,
 CASE WHEN b.status<>'verified' THEN 'awaiting_verification'
      WHEN coalesce(a.allocated_amount,0)=0 THEN 'unmatched'
      WHEN coalesce(a.allocated_amount,0)<b.amount THEN 'partially_matched'
      WHEN coalesce(a.allocated_amount,0)=b.amount THEN 'matched'
      ELSE 'overpayment_review' END AS reconciliation_status,
 b.evidence_path,b.notes,b.recorded_by,b.verified_by,b.verified_at,b.created_at
FROM public.courier_bank_receipts b
LEFT JOIN LATERAL (
 SELECT sum(x.amount) AS allocated_amount FROM public.courier_bank_receipt_allocations x
 WHERE x.bank_receipt_id=b.id AND x.status='active'
) a ON true;
GRANT SELECT ON public.courier_bank_receipt_reconciliation TO authenticated;
NOTIFY pgrst,'reload schema';