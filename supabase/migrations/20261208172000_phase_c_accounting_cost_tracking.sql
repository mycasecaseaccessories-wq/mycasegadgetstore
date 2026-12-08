-- Phase C: accounting cost tracking (weighted-average, MMK base currency).
-- Cost data is deliberately stored in admin-only tables; public product/order
-- APIs must never expose supplier costs or profit margins.

CREATE TABLE IF NOT EXISTS public.inventory_costs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid REFERENCES public.products(id) ON DELETE CASCADE,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE CASCADE,
  average_cost_mmk numeric(14,2),
  costed_stock_qty integer NOT NULL DEFAULT 0 CHECK (costed_stock_qty >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_costs_exactly_one_target
    CHECK ((product_id IS NOT NULL)::integer + (variant_id IS NOT NULL)::integer = 1)
);

CREATE UNIQUE INDEX IF NOT EXISTS inventory_costs_product_uidx
  ON public.inventory_costs(product_id) WHERE product_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS inventory_costs_variant_uidx
  ON public.inventory_costs(variant_id) WHERE variant_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.order_item_costs (
  order_item_id uuid PRIMARY KEY REFERENCES public.order_items(id) ON DELETE CASCADE,
  unit_cost_mmk numeric(14,2),
  costed_quantity integer NOT NULL DEFAULT 0 CHECK (costed_quantity >= 0),
  line_cost_mmk numeric(14,2) NOT NULL DEFAULT 0 CHECK (line_cost_mmk >= 0),
  cost_status text NOT NULL DEFAULT 'pending'
    CHECK (cost_status IN ('pending', 'costed', 'partial', 'missing')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.purchase_order_items
  ADD COLUMN IF NOT EXISTS landed_unit_cost_mmk numeric(14,2);

ALTER TABLE public.inventory_costs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_item_costs ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.inventory_costs TO authenticated;
GRANT SELECT ON public.order_item_costs TO authenticated;

DROP POLICY IF EXISTS "admin read inventory costs" ON public.inventory_costs;
CREATE POLICY "admin read inventory costs"
  ON public.inventory_costs FOR SELECT TO authenticated
  USING (private.has_role((SELECT auth.uid()), 'admin'::public.app_role));

DROP POLICY IF EXISTS "admin read order item costs" ON public.order_item_costs;
CREATE POLICY "admin read order item costs"
  ON public.order_item_costs FOR SELECT TO authenticated
  USING (private.has_role((SELECT auth.uid()), 'admin'::public.app_role));

CREATE OR REPLACE FUNCTION private.apply_inventory_receipt_cost(
  p_product_id uuid,
  p_variant_id uuid,
  p_quantity integer,
  p_landed_unit_cost_mmk numeric
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 OR p_landed_unit_cost_mmk IS NULL OR p_landed_unit_cost_mmk < 0 THEN
    RAISE EXCEPTION 'Invalid received quantity or landed unit cost';
  END IF;
  IF (p_product_id IS NOT NULL)::integer + (p_variant_id IS NOT NULL)::integer <> 1 THEN
    RAISE EXCEPTION 'Exactly one product or variant must be selected';
  END IF;

  IF p_variant_id IS NOT NULL THEN
    INSERT INTO public.inventory_costs (variant_id, average_cost_mmk, costed_stock_qty)
    VALUES (p_variant_id, round(p_landed_unit_cost_mmk, 2), p_quantity)
    ON CONFLICT (variant_id) WHERE variant_id IS NOT NULL
    DO UPDATE SET
      average_cost_mmk = round(
        (
          COALESCE(public.inventory_costs.average_cost_mmk, 0) * public.inventory_costs.costed_stock_qty
          + EXCLUDED.average_cost_mmk * EXCLUDED.costed_stock_qty
        ) / NULLIF(public.inventory_costs.costed_stock_qty + EXCLUDED.costed_stock_qty, 0),
        2
      ),
      costed_stock_qty = public.inventory_costs.costed_stock_qty + EXCLUDED.costed_stock_qty,
      updated_at = now();
  ELSE
    INSERT INTO public.inventory_costs (product_id, average_cost_mmk, costed_stock_qty)
    VALUES (p_product_id, round(p_landed_unit_cost_mmk, 2), p_quantity)
    ON CONFLICT (product_id) WHERE product_id IS NOT NULL
    DO UPDATE SET
      average_cost_mmk = round(
        (
          COALESCE(public.inventory_costs.average_cost_mmk, 0) * public.inventory_costs.costed_stock_qty
          + EXCLUDED.average_cost_mmk * EXCLUDED.costed_stock_qty
        ) / NULLIF(public.inventory_costs.costed_stock_qty + EXCLUDED.costed_stock_qty, 0),
        2
      ),
      costed_stock_qty = public.inventory_costs.costed_stock_qty + EXCLUDED.costed_stock_qty,
      updated_at = now();
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION private.stock_purchase_line_on_arrival()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_cargo_fee numeric := 0;
  v_line_value numeric := 0;
  v_total_value numeric := 0;
  v_total_quantity numeric := 0;
  v_allocated_cargo numeric := 0;
  v_landed_unit_cost numeric := 0;
BEGIN
  IF NEW.cargo_status = 'arrived'
     AND NEW.stocked_in IS FALSE
     AND (
       TG_OP = 'INSERT'
       OR COALESCE(OLD.cargo_status, '') <> 'arrived'
     )
  THEN
    SELECT COALESCE(cargo_fee, 0)
      INTO v_cargo_fee
    FROM public.purchase_orders
    WHERE id = NEW.po_id;

    v_line_value := COALESCE(NULLIF(NEW.line_total, 0), NEW.unit_cost * NEW.quantity, 0);

    SELECT
      COALESCE(SUM(COALESCE(NULLIF(line_total, 0), unit_cost * quantity, 0)), 0),
      COALESCE(SUM(quantity), 0)
    INTO v_total_value, v_total_quantity
    FROM public.purchase_order_items
    WHERE po_id = NEW.po_id
      AND id IS DISTINCT FROM NEW.id;

    v_total_value := v_total_value + v_line_value;
    v_total_quantity := v_total_quantity + NEW.quantity;

    IF v_total_value > 0 THEN
      v_allocated_cargo := v_cargo_fee * v_line_value / v_total_value;
    ELSIF v_total_quantity > 0 THEN
      v_allocated_cargo := v_cargo_fee * NEW.quantity / v_total_quantity;
    END IF;

    v_landed_unit_cost := round(
      COALESCE(NEW.unit_cost, 0)
      + COALESCE(v_allocated_cargo / NULLIF(NEW.quantity, 0), 0),
      2
    );

    IF NEW.variant_id IS NOT NULL THEN
      UPDATE public.product_variants
      SET stock_in = COALESCE(stock_in, 0) + NEW.quantity,
          updated_at = now()
      WHERE id = NEW.variant_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'Purchase receipt variant not found'; END IF;
      PERFORM private.apply_inventory_receipt_cost(NULL, NEW.variant_id, NEW.quantity, v_landed_unit_cost);
    ELSIF NEW.product_id IS NOT NULL THEN
      UPDATE public.products
      SET stock_in = COALESCE(stock_in, 0) + NEW.quantity,
          updated_at = now()
      WHERE id = NEW.product_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'Purchase receipt product not found'; END IF;
      PERFORM private.apply_inventory_receipt_cost(NEW.product_id, NULL, NEW.quantity, v_landed_unit_cost);
    END IF;

    NEW.landed_unit_cost_mmk := v_landed_unit_cost;
    NEW.stocked_in := TRUE;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_auto_stock_in ON public.purchase_order_items;
DROP TRIGGER IF EXISTS trg_auto_stock_in_ins ON public.purchase_order_items;
DROP FUNCTION IF EXISTS public.auto_stock_in_on_arrival();
DROP FUNCTION IF EXISTS public.auto_stock_in_on_insert();

CREATE TRIGGER trg_auto_stock_in
  BEFORE UPDATE ON public.purchase_order_items
  FOR EACH ROW EXECUTE FUNCTION private.stock_purchase_line_on_arrival();

CREATE TRIGGER trg_auto_stock_in_ins
  BEFORE INSERT ON public.purchase_order_items
  FOR EACH ROW EXECUTE FUNCTION private.stock_purchase_line_on_arrival();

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
BEGIN
  IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed' THEN
    FOR v_item IN
      SELECT id, product_id, variant_id, quantity, fulfillment_type
      FROM public.order_items
      WHERE order_id = NEW.id
      ORDER BY created_at, id
      FOR UPDATE
    LOOP
      IF EXISTS (
        SELECT 1 FROM public.order_item_costs
        WHERE order_item_id = v_item.id
      ) THEN
        CONTINUE;
      END IF;

      IF v_item.fulfillment_type <> 'IN_STOCK' THEN
        INSERT INTO public.order_item_costs
          (order_item_id, costed_quantity, line_cost_mmk, cost_status)
        VALUES (v_item.id, 0, 0, 'pending');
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
      );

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

DROP TRIGGER IF EXISTS trg_capture_completed_order_costs ON public.orders;
CREATE TRIGGER trg_capture_completed_order_costs
  AFTER UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION private.capture_completed_order_costs();

CREATE OR REPLACE FUNCTION private.set_opening_inventory_cost(
  p_product_id uuid,
  p_variant_id uuid,
  p_unit_cost_mmk numeric
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_stock integer;
  v_sold integer;
  v_existing_qty integer := 0;
  v_existing_avg numeric;
  v_uncosted_qty integer;
  v_new_avg numeric;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Admin permission required';
  END IF;
  IF (p_product_id IS NOT NULL)::integer + (p_variant_id IS NOT NULL)::integer <> 1 THEN
    RAISE EXCEPTION 'Select exactly one product or variant';
  END IF;
  IF p_unit_cost_mmk IS NULL OR p_unit_cost_mmk <= 0 THEN
    RAISE EXCEPTION 'Opening unit cost must be greater than zero';
  END IF;

  IF p_variant_id IS NOT NULL THEN
    SELECT stock_in, sold_qty INTO v_stock, v_sold
    FROM public.product_variants WHERE id = p_variant_id FOR UPDATE;
  ELSE
    SELECT stock_in, sold_qty INTO v_stock, v_sold
    FROM public.products WHERE id = p_product_id FOR UPDATE;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Inventory item not found'; END IF;

  IF p_variant_id IS NOT NULL THEN
    SELECT average_cost_mmk, costed_stock_qty INTO v_existing_avg, v_existing_qty
    FROM public.inventory_costs WHERE variant_id = p_variant_id FOR UPDATE;
  ELSE
    SELECT average_cost_mmk, costed_stock_qty INTO v_existing_avg, v_existing_qty
    FROM public.inventory_costs WHERE product_id = p_product_id FOR UPDATE;
  END IF;
  v_existing_qty := COALESCE(v_existing_qty, 0);
  v_uncosted_qty := GREATEST(0, COALESCE(v_stock, 0) - COALESCE(v_sold, 0) - v_existing_qty);

  IF v_uncosted_qty <= 0 THEN
    RAISE EXCEPTION 'There is no uncosted on-hand stock for this item';
  END IF;

  v_new_avg := round(
    (COALESCE(v_existing_avg, 0) * v_existing_qty + p_unit_cost_mmk * v_uncosted_qty)
    / NULLIF(v_existing_qty + v_uncosted_qty, 0),
    2
  );

  IF p_variant_id IS NOT NULL THEN
    INSERT INTO public.inventory_costs (variant_id, average_cost_mmk, costed_stock_qty)
    VALUES (p_variant_id, v_new_avg, v_existing_qty + v_uncosted_qty)
    ON CONFLICT (variant_id) WHERE variant_id IS NOT NULL
    DO UPDATE SET average_cost_mmk = EXCLUDED.average_cost_mmk,
                  costed_stock_qty = EXCLUDED.costed_stock_qty,
                  updated_at = now();
  ELSE
    INSERT INTO public.inventory_costs (product_id, average_cost_mmk, costed_stock_qty)
    VALUES (p_product_id, v_new_avg, v_existing_qty + v_uncosted_qty)
    ON CONFLICT (product_id) WHERE product_id IS NOT NULL
    DO UPDATE SET average_cost_mmk = EXCLUDED.average_cost_mmk,
                  costed_stock_qty = EXCLUDED.costed_stock_qty,
                  updated_at = now();
  END IF;

  RETURN v_uncosted_qty;
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_opening_inventory_cost(
  p_product_id uuid,
  p_variant_id uuid,
  p_unit_cost_mmk numeric
)
RETURNS integer
LANGUAGE sql
SET search_path = ''
AS $function$
  SELECT private.set_opening_inventory_cost(p_product_id, p_variant_id, p_unit_cost_mmk);
$function$;

REVOKE ALL ON FUNCTION public.set_opening_inventory_cost(uuid, uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_opening_inventory_cost(uuid, uuid, numeric) TO authenticated;

CREATE OR REPLACE FUNCTION private.adjust_inventory_stock(
  p_product_id uuid,
  p_variant_id uuid,
  p_expected_stock_in integer,
  p_expected_sold_qty integer,
  p_expected_reserved_qty integer,
  p_direction text,
  p_quantity integer,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_name text;
  v_stock integer;
  v_sold integer;
  v_reserved integer;
  v_next integer;
  v_delta integer;
  v_costed_qty integer;
  v_user_name text;
  v_target_id uuid;
  v_target_type text;
BEGIN
  IF v_uid IS NULL OR NOT (
    private.has_role(v_uid, 'admin'::public.app_role)
    OR private.has_role(v_uid, 'staff'::public.app_role)
  ) THEN
    RAISE EXCEPTION 'Admin or staff permission required';
  END IF;
  IF (p_product_id IS NOT NULL)::integer + (p_variant_id IS NOT NULL)::integer <> 1 THEN
    RAISE EXCEPTION 'Select exactly one product or variant';
  END IF;
  IF p_direction NOT IN ('in', 'out') OR p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Enter a valid stock direction and positive quantity';
  END IF;
  IF NULLIF(btrim(COALESCE(p_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Adjustment reason is required';
  END IF;

  IF p_variant_id IS NOT NULL THEN
    SELECT name, stock_in, sold_qty, reserved_qty
      INTO v_name, v_stock, v_sold, v_reserved
    FROM public.product_variants WHERE id = p_variant_id FOR UPDATE;
    v_target_id := p_variant_id;
    v_target_type := 'variant';
  ELSE
    SELECT name, stock_in, sold_qty, reserved_qty
      INTO v_name, v_stock, v_sold, v_reserved
    FROM public.products WHERE id = p_product_id FOR UPDATE;
    v_target_id := p_product_id;
    v_target_type := 'product';
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Inventory item not found'; END IF;

  IF v_stock IS DISTINCT FROM p_expected_stock_in
     OR v_sold IS DISTINCT FROM p_expected_sold_qty
     OR v_reserved IS DISTINCT FROM p_expected_reserved_qty THEN
    RAISE EXCEPTION 'Stock changed elsewhere. Refresh the inventory and try again.';
  END IF;

  v_delta := CASE WHEN p_direction = 'in' THEN p_quantity ELSE -p_quantity END;
  v_next := v_stock + v_delta;
  IF v_next < v_sold + v_reserved THEN
    RAISE EXCEPTION 'Cannot reduce stock below sold + reserved quantity (%)', v_sold + v_reserved;
  END IF;

  IF p_variant_id IS NOT NULL THEN
    UPDATE public.product_variants SET stock_in = v_next, updated_at = now() WHERE id = p_variant_id;
  ELSE
    UPDATE public.products SET stock_in = v_next, updated_at = now() WHERE id = p_product_id;
  END IF;

  IF p_direction = 'out' THEN
    IF p_variant_id IS NOT NULL THEN
      SELECT costed_stock_qty INTO v_costed_qty
      FROM public.inventory_costs WHERE variant_id = p_variant_id FOR UPDATE;
      UPDATE public.inventory_costs
      SET costed_stock_qty = GREATEST(0, costed_stock_qty - LEAST(costed_stock_qty, p_quantity)),
          updated_at = now()
      WHERE variant_id = p_variant_id;
    ELSE
      SELECT costed_stock_qty INTO v_costed_qty
      FROM public.inventory_costs WHERE product_id = p_product_id FOR UPDATE;
      UPDATE public.inventory_costs
      SET costed_stock_qty = GREATEST(0, costed_stock_qty - LEAST(costed_stock_qty, p_quantity)),
          updated_at = now()
      WHERE product_id = p_product_id;
    END IF;
    v_costed_qty := LEAST(COALESCE(v_costed_qty, 0), p_quantity);
  ELSE
    v_costed_qty := 0;
  END IF;

  v_user_name := NULLIF(auth.jwt() ->> 'email', '');

  INSERT INTO public.activity_logs (
    user_id, user_name, action, entity_type, entity_id, summary, metadata
  ) VALUES (
    v_uid, v_user_name, 'inventory.adjust', 'inventory', v_target_id::text,
    format('%s · %s · %s units', CASE WHEN p_direction = 'in' THEN 'Stock in' ELSE 'Stock out' END, v_name, p_quantity),
    jsonb_build_object(
      'source', 'manual_adjustment',
      'target_type', v_target_type,
      'product_id', p_product_id,
      'variant_id', p_variant_id,
      'direction', p_direction,
      'quantity', p_quantity,
      'delta', v_delta,
      'stock_before', v_stock,
      'stock_after', v_next,
      'reason', btrim(p_reason),
      'costed_stock_removed', CASE WHEN p_direction = 'out' THEN LEAST(COALESCE(v_costed_qty, 0), p_quantity) ELSE 0 END
    )
  );

  RETURN jsonb_build_object('id', v_target_id, 'stock_in', v_next);
END;
$function$;

CREATE OR REPLACE FUNCTION public.adjust_inventory_stock(
  p_product_id uuid,
  p_variant_id uuid,
  p_expected_stock_in integer,
  p_expected_sold_qty integer,
  p_expected_reserved_qty integer,
  p_direction text,
  p_quantity integer,
  p_reason text
)
RETURNS jsonb
LANGUAGE sql
SET search_path = ''
AS $function$
  SELECT private.adjust_inventory_stock(
    p_product_id, p_variant_id, p_expected_stock_in, p_expected_sold_qty,
    p_expected_reserved_qty, p_direction, p_quantity, p_reason
  );
$function$;

REVOKE ALL ON FUNCTION public.adjust_inventory_stock(uuid, uuid, integer, integer, integer, text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.adjust_inventory_stock(uuid, uuid, integer, integer, integer, text, integer, text) TO authenticated;

REVOKE ALL ON FUNCTION private.apply_inventory_receipt_cost(uuid, uuid, integer, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.stock_purchase_line_on_arrival() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.capture_completed_order_costs() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.set_opening_inventory_cost(uuid, uuid, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.adjust_inventory_stock(uuid, uuid, integer, integer, integer, text, integer, text) FROM PUBLIC, anon, authenticated;

-- Existing completed orders cannot be assigned a historical cost safely.
-- Explicitly mark them missing so profit reports never imply false precision.
INSERT INTO public.order_item_costs (order_item_id, costed_quantity, line_cost_mmk, cost_status)
SELECT oi.id, 0, 0, 'missing'
FROM public.order_items oi
JOIN public.orders o ON o.id = oi.order_id
WHERE o.status = 'completed'
ON CONFLICT (order_item_id) DO NOTHING;
