-- Ensure the payment RPC runs with the caller's privileges so table RLS
-- policies remain the enforcement boundary for staff/admin operations.
ALTER FUNCTION public.record_preorder_payment(uuid, text, numeric, uuid, text, text)
  SECURITY INVOKER;
REVOKE ALL ON FUNCTION public.record_preorder_payment(uuid, text, numeric, uuid, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_preorder_payment(uuid, text, numeric, uuid, text, text)
  TO authenticated;
