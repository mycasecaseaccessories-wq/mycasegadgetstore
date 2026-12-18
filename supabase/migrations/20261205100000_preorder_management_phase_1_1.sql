-- My Case Preorder Management Phase 1.1
-- Additive, per-order-item fulfillment and auditable payment/shortage records.
-- Payment choice: deposit or full payment. Shipping: individual per order item.
-- Supplier shortage: customer may choose refund or an alternative product.

CREATE TABLE IF NOT EXISTS public.order_payment_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  payment_kind text NOT NULL CHECK (payment_kind IN ('deposit', 'balance', 'full', 'refund')),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  payment_method_id uuid REFERENCES public.payment_methods(id) ON DELETE SET NULL,
  reference text,
  note text,
  idempotency_key text UNIQUE,
  recorded_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_order_payment_transactions_order
  ON public.order_payment_transactions(order_id, created_at DESC);


-- Preserve the legacy aggregate deposit balance as an opening ledger entry.
INSERT INTO public.order_payment_transactions (
  order_id, payment_kind, amount, note
)
SELECT
  o.id, 'deposit', o.deposit_paid,
  'Opening balance migrated from the existing order deposit_paid field'
FROM public.orders o
WHERE o.deposit_paid > 0
  AND EXISTS (
    SELECT 1 FROM public.order_items oi
    WHERE oi.order_id = o.id AND oi.fulfillment_type = 'PREORDER'
  )
  AND NOT EXISTS (
    SELECT 1 FROM public.order_payment_transactions tx
    WHERE tx.order_id = o.id
  );


CREATE TABLE IF NOT EXISTS public.preorder_fulfillments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_item_id uuid NOT NULL UNIQUE REFERENCES public.order_items(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'preparing', 'shipped', 'delivered', 'cancelled', 'returned')),
  recipient_name text,
  recipient_phone text,
  shipping_address text,
  shipping_provider text,
  tracking_number text,
  shipping_fee numeric(14,2) NOT NULL DEFAULT 0 CHECK (shipping_fee >= 0),
  shipped_at timestamptz,
  delivered_at timestamptz,
  notes text,
  updated_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_preorder_fulfillments_status
  ON public.preorder_fulfillments(status, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.preorder_shortage_resolutions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_item_id uuid NOT NULL REFERENCES public.order_items(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'refund_pending', 'refunded', 'alternative_offered',
                      'alternative_accepted', 'alternative_rejected', 'resolved')),
  resolution_type text CHECK (resolution_type IN ('refund', 'alternative')),
  shortage_quantity integer NOT NULL CHECK (shortage_quantity > 0),
  refund_amount numeric(14,2) CHECK (refund_amount IS NULL OR refund_amount >= 0),
  alternative_product_name text,
  alternative_variant text,
  alternative_price_difference numeric(14,2),
  customer_note text,
  admin_note text,
  resolved_by uuid,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_preorder_shortage_order_item
  ON public.preorder_shortage_resolutions(order_item_id, created_at DESC);

-- All records are visible to the owning customer and admin/staff; only admin/staff
-- can create or modify operational records. Customers cannot self-record payments.
ALTER TABLE public.order_payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.preorder_fulfillments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.preorder_shortage_resolutions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "order payment owner or staff read" ON public.order_payment_transactions;
CREATE POLICY "order payment owner or staff read"
ON public.order_payment_transactions FOR SELECT TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.user_id = auth.uid())
  OR private.has_role(auth.uid(), 'admin'::app_role)
  OR private.has_role(auth.uid(), 'staff'::app_role)
);
DROP POLICY IF EXISTS "order payment staff insert" ON public.order_payment_transactions;
CREATE POLICY "order payment staff insert"
ON public.order_payment_transactions FOR INSERT TO authenticated
WITH CHECK (
  private.has_role(auth.uid(), 'admin'::app_role)
  OR private.has_role(auth.uid(), 'staff'::app_role)
);
DROP POLICY IF EXISTS "order payment admin update" ON public.order_payment_transactions;
CREATE POLICY "order payment admin update"
ON public.order_payment_transactions FOR UPDATE TO authenticated
USING (private.has_role(auth.uid(), 'admin'::app_role))
WITH CHECK (private.has_role(auth.uid(), 'admin'::app_role));
DROP POLICY IF EXISTS "order payment admin delete" ON public.order_payment_transactions;
CREATE POLICY "order payment admin delete"
ON public.order_payment_transactions FOR DELETE TO authenticated
USING (private.has_role(auth.uid(), 'admin'::app_role));

DROP POLICY IF EXISTS "preorder fulfillment owner or staff read" ON public.preorder_fulfillments;
CREATE POLICY "preorder fulfillment owner or staff read"
ON public.preorder_fulfillments FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    WHERE oi.id = order_item_id AND o.user_id = auth.uid()
  )
  OR private.has_role(auth.uid(), 'admin'::app_role)
  OR private.has_role(auth.uid(), 'staff'::app_role)
);
DROP POLICY IF EXISTS "preorder fulfillment staff insert" ON public.preorder_fulfillments;
CREATE POLICY "preorder fulfillment staff insert"
ON public.preorder_fulfillments FOR INSERT TO authenticated
WITH CHECK (
  private.has_role(auth.uid(), 'admin'::app_role)
  OR private.has_role(auth.uid(), 'staff'::app_role)
);
DROP POLICY IF EXISTS "preorder fulfillment staff update" ON public.preorder_fulfillments;
CREATE POLICY "preorder fulfillment staff update"
ON public.preorder_fulfillments FOR UPDATE TO authenticated
USING (
  private.has_role(auth.uid(), 'admin'::app_role)
  OR private.has_role(auth.uid(), 'staff'::app_role)
)
WITH CHECK (
  private.has_role(auth.uid(), 'admin'::app_role)
  OR private.has_role(auth.uid(), 'staff'::app_role)
);
DROP POLICY IF EXISTS "preorder fulfillment admin delete" ON public.preorder_fulfillments;
CREATE POLICY "preorder fulfillment admin delete"
ON public.preorder_fulfillments FOR DELETE TO authenticated
USING (private.has_role(auth.uid(), 'admin'::app_role));

DROP POLICY IF EXISTS "preorder shortage owner or staff read" ON public.preorder_shortage_resolutions;
CREATE POLICY "preorder shortage owner or staff read"
ON public.preorder_shortage_resolutions FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    WHERE oi.id = order_item_id AND o.user_id = auth.uid()
  )
  OR private.has_role(auth.uid(), 'admin'::app_role)
  OR private.has_role(auth.uid(), 'staff'::app_role)
);
DROP POLICY IF EXISTS "preorder shortage staff insert" ON public.preorder_shortage_resolutions;
CREATE POLICY "preorder shortage staff insert"
ON public.preorder_shortage_resolutions FOR INSERT TO authenticated
WITH CHECK (
  private.has_role(auth.uid(), 'admin'::app_role)
  OR private.has_role(auth.uid(), 'staff'::app_role)
);
DROP POLICY IF EXISTS "preorder shortage staff update" ON public.preorder_shortage_resolutions;
CREATE POLICY "preorder shortage staff update"
ON public.preorder_shortage_resolutions FOR UPDATE TO authenticated
USING (
  private.has_role(auth.uid(), 'admin'::app_role)
  OR private.has_role(auth.uid(), 'staff'::app_role)
)
WITH CHECK (
  private.has_role(auth.uid(), 'admin'::app_role)
  OR private.has_role(auth.uid(), 'staff'::app_role)
);
DROP POLICY IF EXISTS "preorder shortage admin delete" ON public.preorder_shortage_resolutions;
CREATE POLICY "preorder shortage admin delete"
ON public.preorder_shortage_resolutions FOR DELETE TO authenticated
USING (private.has_role(auth.uid(), 'admin'::app_role));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.order_payment_transactions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.preorder_fulfillments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.preorder_shortage_resolutions TO authenticated;
REVOKE ALL ON public.order_payment_transactions FROM anon;
REVOKE ALL ON public.preorder_fulfillments FROM anon;
REVOKE ALL ON public.preorder_shortage_resolutions FROM anon;

-- Atomic payment ledger write and legacy order balance synchronization.
-- This function is the only supported write path for preorder payment transactions.
CREATE OR REPLACE FUNCTION public.record_preorder_payment(
  p_order_id uuid,
  p_payment_kind text,
  p_amount numeric,
  p_payment_method_id uuid DEFAULT NULL,
  p_reference text DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public, private
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_order public.orders%ROWTYPE;
  v_paid numeric(14,2) := 0;
  v_net_paid numeric(14,2) := 0;
  v_deposit_total numeric(14,2) := 0;
  v_deposit_remaining numeric(14,2) := 0;
  v_item record;
  v_item_deposit numeric(14,2);
  v_transaction_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT (
    private.has_role(v_uid, 'admin'::app_role)
    OR private.has_role(v_uid, 'staff'::app_role)
  ) THEN
    RAISE EXCEPTION 'Admin or staff permission required';
  END IF;

  IF p_payment_kind NOT IN ('deposit', 'balance', 'full', 'refund') THEN
    RAISE EXCEPTION 'Invalid payment type';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF p_payment_method_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.payment_methods
    WHERE id = p_payment_method_id AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Selected payment method is unavailable';
  END IF;

  SELECT COALESCE(SUM(
    CASE WHEN payment_kind = 'refund' THEN -amount ELSE amount END
  ), 0)
  INTO v_paid
  FROM public.order_payment_transactions
  WHERE order_id = p_order_id;

  IF p_payment_kind = 'deposit'
    AND p_amount > GREATEST(0, COALESCE(v_order.deposit_total, 0) - LEAST(v_paid, COALESCE(v_order.deposit_total, 0))) THEN
    RAISE EXCEPTION 'Deposit exceeds the remaining required deposit';
  END IF;
  IF p_payment_kind = 'full'
    AND ABS(p_amount - GREATEST(0, v_order.total - v_paid)) > 0.01 THEN
    RAISE EXCEPTION 'Full payment must settle the remaining order balance';
  END IF;

  IF p_payment_kind = 'refund' THEN
    IF p_amount > v_paid THEN
      RAISE EXCEPTION 'Refund cannot exceed the amount already paid';
    END IF;
    v_net_paid := GREATEST(0, v_paid - p_amount);
  ELSE
    IF p_amount > GREATEST(0, v_order.total - v_paid) THEN
      RAISE EXCEPTION 'Payment exceeds the remaining order balance';
    END IF;
    v_net_paid := v_paid + p_amount;
  END IF;

  INSERT INTO public.order_payment_transactions (
    order_id, payment_kind, amount, payment_method_id, reference, note, recorded_by
  ) VALUES (
    p_order_id, p_payment_kind, p_amount, p_payment_method_id,
    NULLIF(BTRIM(p_reference), ''), NULLIF(BTRIM(p_note), ''), v_uid
  ) RETURNING id INTO v_transaction_id;

  v_deposit_total := GREATEST(0, COALESCE(v_order.deposit_total, 0));
  v_deposit_remaining := LEAST(v_net_paid, v_deposit_total);

  -- Allocate paid deposit against preorder line items without exceeding each
  -- line's required deposit. Any balance payment remains at order level.
  FOR v_item IN
    SELECT id, COALESCE(deposit_required, 0) AS deposit_required
    FROM public.order_items
    WHERE order_id = p_order_id
    ORDER BY created_at, id
    FOR UPDATE
  LOOP
    v_item_deposit := LEAST(v_item.deposit_required, v_deposit_remaining);
    UPDATE public.order_items
    SET deposit_paid = v_item_deposit
    WHERE id = v_item.id;
    v_deposit_remaining := GREATEST(0, v_deposit_remaining - v_item_deposit);
  END LOOP;

  UPDATE public.orders
  SET
    deposit_paid = LEAST(v_net_paid, v_deposit_total),
    balance_amount = GREATEST(0, total - v_net_paid),
    payment_status = CASE
      WHEN v_net_paid >= total THEN 'paid'
      WHEN v_net_paid > 0 THEN 'partial'
      WHEN p_payment_kind = 'refund' THEN 'refunded'
      ELSE 'unpaid'
    END,
    deposit_status = CASE
      WHEN v_deposit_total = 0 OR LEAST(v_net_paid, v_deposit_total) >= v_deposit_total THEN 'paid'
      WHEN LEAST(v_net_paid, v_deposit_total) > 0 THEN 'partial'
      ELSE 'unpaid'
    END,
    updated_at = now()
  WHERE id = p_order_id;

  RETURN v_transaction_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.record_preorder_payment(uuid, text, numeric, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_preorder_payment(uuid, text, numeric, uuid, text, text) TO authenticated;
