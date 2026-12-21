-- Align Production RLS/privileges with the tested courier reconciliation schema.
-- These tables remain append-only for allocation and audit history.
DROP POLICY IF EXISTS "courier remittance allocations staff insert" ON public.courier_remittance_allocations;
CREATE POLICY "courier remittance allocations staff insert"
ON public.courier_remittance_allocations
FOR INSERT TO authenticated
WITH CHECK (
  private.has_role((select auth.uid()),'admin'::app_role)
  OR private.has_role((select auth.uid()),'staff'::app_role)
);

DROP POLICY IF EXISTS "courier bank receipt allocations staff insert" ON public.courier_bank_receipt_allocations;
CREATE POLICY "courier bank receipt allocations staff insert"
ON public.courier_bank_receipt_allocations
FOR INSERT TO authenticated
WITH CHECK (
  private.has_role((select auth.uid()),'admin'::app_role)
  OR private.has_role((select auth.uid()),'staff'::app_role)
);

DROP POLICY IF EXISTS "courier financial events staff insert" ON public.courier_financial_events;
CREATE POLICY "courier financial events staff insert"
ON public.courier_financial_events
FOR INSERT TO authenticated
WITH CHECK (
  private.has_role((select auth.uid()),'admin'::app_role)
  OR private.has_role((select auth.uid()),'staff'::app_role)
);

GRANT INSERT ON public.courier_remittance_allocations TO authenticated;
GRANT INSERT ON public.courier_bank_receipt_allocations TO authenticated;
GRANT INSERT ON public.courier_financial_events TO authenticated;

REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
ON public.courier_remittance_allocations, public.courier_bank_receipt_allocations, public.courier_financial_events
FROM authenticated;

NOTIFY pgrst,'reload schema';
