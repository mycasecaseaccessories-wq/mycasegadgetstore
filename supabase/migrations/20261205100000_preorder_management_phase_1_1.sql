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
