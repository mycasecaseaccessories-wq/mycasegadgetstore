-- Consolidate activity history access into one SELECT policy to avoid
-- overlapping permissive policies while allowing staff to read inventory logs.
DROP POLICY IF EXISTS "staff read inventory activity" ON public.activity_logs;
DROP POLICY IF EXISTS "admin read activity" ON public.activity_logs;
CREATE POLICY "admin read activity"
  ON public.activity_logs
  FOR SELECT
  TO authenticated
  USING (
    private.has_role((SELECT auth.uid()), 'admin'::app_role)
    OR (
      entity_type = 'inventory'
      AND private.has_role((SELECT auth.uid()), 'staff'::app_role)
    )
  );
