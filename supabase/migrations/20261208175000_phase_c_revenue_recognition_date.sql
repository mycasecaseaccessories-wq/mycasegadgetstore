-- Track the date revenue is recognized, independently of when an order was first placed.
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS completed_at timestamptz;

-- Existing completed orders have no dedicated completion timestamp. Their last
-- updated_at value is the best available historical approximation.
UPDATE public.orders
SET completed_at = updated_at
WHERE status = 'completed' AND completed_at IS NULL;

CREATE OR REPLACE FUNCTION private.set_order_completed_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed' THEN
    NEW.completed_at := COALESCE(OLD.completed_at, now());
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_set_order_completed_at ON public.orders;
CREATE TRIGGER trg_set_order_completed_at
  BEFORE UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION private.set_order_completed_at();

REVOKE ALL ON FUNCTION private.set_order_completed_at() FROM PUBLIC, anon, authenticated;
