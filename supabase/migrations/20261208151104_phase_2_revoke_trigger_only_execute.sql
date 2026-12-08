-- Applied to Production on 2026-12-08.
-- Trigger execution does not require API roles to have direct EXECUTE privileges.
REVOKE EXECUTE ON FUNCTION public.prevent_received_line_reversal() FROM PUBLIC, anon, authenticated;
