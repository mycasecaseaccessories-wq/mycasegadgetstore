-- Also timestamp orders that are created directly in a completed state.
CREATE OR REPLACE FUNCTION private.set_order_completed_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF NEW.status = 'completed'
     AND (
       TG_OP = 'INSERT'
       OR OLD.status IS DISTINCT FROM 'completed'
     ) THEN
    NEW.completed_at := COALESCE(NEW.completed_at, now());
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_set_order_completed_at ON public.orders;
CREATE TRIGGER trg_set_order_completed_at
  BEFORE INSERT OR UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION private.set_order_completed_at();

REVOKE ALL ON FUNCTION private.set_order_completed_at() FROM PUBLIC, anon, authenticated;
