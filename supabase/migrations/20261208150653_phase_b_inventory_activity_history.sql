-- Phase B: inventory receipt audit trail and staff-scoped inventory history.
CREATE INDEX IF NOT EXISTS idx_activity_logs_inventory_created
  ON public.activity_logs (created_at DESC)
  WHERE entity_type = 'inventory';

DROP POLICY IF EXISTS "staff read inventory activity" ON public.activity_logs;
CREATE POLICY "staff read inventory activity"
  ON public.activity_logs
  FOR SELECT
  TO authenticated
  USING (
    entity_type = 'inventory'
    AND (
      private.has_role((SELECT auth.uid()), 'admin'::app_role)
      OR private.has_role((SELECT auth.uid()), 'staff'::app_role)
    )
  );

CREATE OR REPLACE FUNCTION public.log_purchase_stock_receipt()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_stock_after integer;
  v_entity_id uuid;
BEGIN
  IF NEW.stocked_in IS TRUE
     AND (TG_OP = 'INSERT' OR OLD.stocked_in IS DISTINCT FROM TRUE)
  THEN
    IF NEW.variant_id IS NOT NULL THEN
      SELECT stock_in INTO v_stock_after
      FROM public.product_variants
      WHERE id = NEW.variant_id;
      v_entity_id := NEW.variant_id;
    ELSIF NEW.product_id IS NOT NULL THEN
      SELECT stock_in INTO v_stock_after
      FROM public.products
      WHERE id = NEW.product_id;
      v_entity_id := NEW.product_id;
    ELSE
      RETURN NEW;
    END IF;

    INSERT INTO public.activity_logs (
      user_id, user_name, action, entity_type, entity_id, summary, metadata
    ) VALUES (
      auth.uid(),
      NULL,
      'inventory.receipt',
      'inventory',
      v_entity_id::text,
      format('Received %s units of %s', NEW.quantity, NEW.product_name),
      jsonb_build_object(
        'source', 'purchase_receipt',
        'purchase_order_id', NEW.po_id,
        'purchase_order_item_id', NEW.id,
        'product_id', NEW.product_id,
        'variant_id', NEW.variant_id,
        'product_name', NEW.product_name,
        'quantity', NEW.quantity,
        'stock_before', GREATEST(0, COALESCE(v_stock_after, 0) - NEW.quantity),
        'stock_after', COALESCE(v_stock_after, 0)
      )
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_log_purchase_stock_receipt ON public.purchase_order_items;
CREATE TRIGGER trg_log_purchase_stock_receipt
  AFTER INSERT OR UPDATE OF cargo_status ON public.purchase_order_items
  FOR EACH ROW
  EXECUTE FUNCTION public.log_purchase_stock_receipt();

REVOKE ALL ON FUNCTION public.log_purchase_stock_receipt() FROM PUBLIC, anon, authenticated;
