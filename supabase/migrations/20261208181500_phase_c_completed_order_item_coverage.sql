-- Capture costs for orders that are inserted directly as completed and
-- for completed orders whose items are inserted/fulfilled after the order row.
DROP TRIGGER IF EXISTS trg_capture_completed_order_costs ON public.orders;
CREATE TRIGGER trg_capture_completed_order_costs
  AFTER INSERT OR UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION private.capture_completed_order_costs();

CREATE OR REPLACE FUNCTION private.retry_completed_order_cost_capture()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.fulfillment_type = 'IN_STOCK'
     AND (
       TG_OP = 'INSERT'
       OR OLD.fulfillment_type IS DISTINCT FROM 'IN_STOCK'
     ) THEN
    UPDATE public.orders
    SET status = status
    WHERE id = NEW.order_id AND status = 'completed';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_retry_completed_order_cost_capture ON public.order_items;
CREATE TRIGGER trg_retry_completed_order_cost_capture
  AFTER INSERT OR UPDATE OF fulfillment_type ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION private.retry_completed_order_cost_capture();

REVOKE ALL ON FUNCTION private.retry_completed_order_cost_capture() FROM PUBLIC, anon, authenticated;
