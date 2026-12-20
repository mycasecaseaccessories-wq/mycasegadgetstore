-- Status events are an audit timeline: staff can read and append, never rewrite or delete.
DROP POLICY IF EXISTS "delivery status events staff manage" ON public.delivery_status_events;
CREATE POLICY "delivery status events staff read"
ON public.delivery_status_events FOR SELECT TO authenticated
USING (
  private.has_role((select auth.uid()), 'admin'::app_role)
  OR private.has_role((select auth.uid()), 'staff'::app_role)
);
CREATE POLICY "delivery status events staff insert"
ON public.delivery_status_events FOR INSERT TO authenticated
WITH CHECK (
  private.has_role((select auth.uid()), 'admin'::app_role)
  OR private.has_role((select auth.uid()), 'staff'::app_role)
);
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.delivery_status_events FROM authenticated;
GRANT SELECT, INSERT ON public.delivery_status_events TO authenticated;
REVOKE ALL ON public.delivery_status_events FROM anon;
