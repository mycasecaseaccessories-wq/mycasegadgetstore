-- Reconcile preorder COGS when a preorder line is later fulfilled.
CREATE OR REPLACE FUNCTION private.capture_completed_order_costs()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_item record;
  v_average_cost numeric;
  v_costed_qty integer;
  v_allocated_qty integer;
  v_cost_status text;
  v_existing_status text;
BEGIN
  IF NEW.status = 'completed' THEN
    FOR v_item IN
      SELECT id, product_id, variant_id, quantity, fulfillment_type
      FROM public.order_items
      WHERE order_id = NEW.id
      ORDER BY created_at, id
      FOR UPDATE
    LOOP
      SELECT cost_status INTO v_existing_status
      FROM public.order_item_costs
      WHERE order_item_id = v_item.id
      FOR UPDATE;

      IF FOUND AND v_existing_status <> 'pending' THEN
        CONTINUE;
      END IF;

      IF v_item.fulfillment_type <> 'IN_STOCK' THEN
        IF NOT FOUND THEN
          INSERT INTO public.order_item_costs
            (order_item_id, costed_quantity, line_cost_mmk, cost_status)
          VALUES (v_item.id, 0, 0, 'pending');
        END IF;
        CONTINUE;
      END IF;

      v_average_cost := NULL;
      v_costed_qty := 0;

      IF v_item.variant_id IS NOT NULL THEN
        SELECT average_cost_mmk, costed_stock_qty
          INTO v_average_cost, v_costed_qty
        FROM public.inventory_costs
        WHERE variant_id = v_item.variant_id
        FOR UPDATE;
      ELSIF v_item.product_id IS NOT NULL THEN
        SELECT average_cost_mmk, costed_stock_qty
          INTO v_average_cost, v_costed_qty
        FROM public.inventory_costs
        WHERE product_id = v_item.product_id
        FOR UPDATE;
      END IF;

      v_allocated_qty := CASE
        WHEN v_average_cost IS NOT NULL THEN LEAST(v_item.quantity, COALESCE(v_costed_qty, 0))
        ELSE 0
      END;

      v_cost_status := CASE
        WHEN v_allocated_qty = v_item.quantity THEN 'costed'
        WHEN v_allocated_qty > 0 THEN 'partial'
        ELSE 'missing'
      END;

      INSERT INTO public.order_item_costs
        (order_item_id, unit_cost_mmk, costed_quantity, line_cost_mmk, cost_status)
      VALUES (
        v_item.id,
        CASE WHEN v_allocated_qty > 0 THEN round(v_average_cost, 2) ELSE NULL END,
        v_allocated_qty,
        round(COALESCE(v_average_cost, 0) * v_allocated_qty, 2),
        v_cost_status
      )
      ON CONFLICT (order_item_id)
      DO UPDATE SET
        unit_cost_mmk = EXCLUDED.unit_cost_mmk,
        costed_quantity = EXCLUDED.costed_quantity,
        line_cost_mmk = EXCLUDED.line_cost_mmk,
        cost_status = EXCLUDED.cost_status,
        updated_at = now();

      IF v_allocated_qty > 0 THEN
        IF v_item.variant_id IS NOT NULL THEN
          UPDATE public.inventory_costs
          SET costed_stock_qty = GREATEST(0, costed_stock_qty - v_allocated_qty),
              updated_at = now()
          WHERE variant_id = v_item.variant_id;
        ELSIF v_item.product_id IS NOT NULL THEN
          UPDATE public.inventory_costs
          SET costed_stock_qty = GREATEST(0, costed_stock_qty - v_allocated_qty),
              updated_at = now()
          WHERE product_id = v_item.product_id;
        END IF;
      END IF;
    END LOOP;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION private.retry_completed_order_cost_capture()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.fulfillment_type = 'IN_STOCK'
     AND OLD.fulfillment_type IS DISTINCT FROM 'IN_STOCK' THEN
    UPDATE public.orders
    SET status = status
    WHERE id = NEW.order_id AND status = 'completed';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_retry_completed_order_cost_capture ON public.order_items;
CREATE TRIGGER trg_retry_completed_order_cost_capture
  AFTER UPDATE OF fulfillment_type ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION private.retry_completed_order_cost_capture();

REVOKE ALL ON FUNCTION private.capture_completed_order_costs() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.retry_completed_order_cost_capture() FROM PUBLIC, anon, authenticated;
