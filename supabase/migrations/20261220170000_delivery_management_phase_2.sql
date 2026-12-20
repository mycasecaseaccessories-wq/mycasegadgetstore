-- My Case Delivery Management - Phase 2 schema foundation
-- Additive only: preserves existing orders.delivery_status, orders.tracking_number,
-- and preorder_fulfillments. No production data is rewritten by this migration.

CREATE TABLE IF NOT EXISTS public.delivery_couriers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  phone text,
  service_area text,
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.delivery_shipments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  order_item_id uuid REFERENCES public.order_items(id) ON DELETE SET NULL,
  courier_id uuid REFERENCES public.delivery_couriers(id) ON DELETE SET NULL,
  tracking_number text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN (
      'pending', 'preparing', 'ready_for_pickup', 'picked_up',
      'in_transit', 'out_for_delivery', 'delivered',
      'delivery_failed', 'returned', 'cancelled'
    )),
  recipient_name text,
  recipient_phone text,
  address_line text,
  city text,
  region text,
  postal_code text,
  delivery_instructions text,
  shipping_fee numeric(14,2) NOT NULL DEFAULT 0 CHECK (shipping_fee >= 0),
  cod_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (cod_amount >= 0),
  cod_status text NOT NULL DEFAULT 'not_required'
    CHECK (cod_status IN ('not_required', 'pending', 'collected', 'remitted', 'reconciled', 'refunded')),
  delivery_attempts integer NOT NULL DEFAULT 0 CHECK (delivery_attempts >= 0),
  picked_up_at timestamptz,
  delivered_at timestamptz,
  proof_of_delivery_url text,
  delivery_note text,
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT delivery_shipments_tracking_nonblank
    CHECK (tracking_number IS NULL OR length(btrim(tracking_number)) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS delivery_shipments_tracking_uidx
  ON public.delivery_shipments (tracking_number)
  WHERE tracking_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS delivery_shipments_order_idx
  ON public.delivery_shipments (order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS delivery_shipments_status_idx
  ON public.delivery_shipments (status, updated_at DESC);
CREATE INDEX IF NOT EXISTS delivery_shipments_courier_idx
  ON public.delivery_shipments (courier_id, status)
  WHERE courier_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.delivery_status_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id uuid NOT NULL REFERENCES public.delivery_shipments(id) ON DELETE CASCADE,
  previous_status text,
  new_status text NOT NULL
    CHECK (new_status IN (
      'pending', 'preparing', 'ready_for_pickup', 'picked_up',
      'in_transit', 'out_for_delivery', 'delivered',
      'delivery_failed', 'returned', 'cancelled'
    )),
  note text,
  location_text text,
  changed_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS delivery_status_events_shipment_idx
  ON public.delivery_status_events (shipment_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.delivery_cod_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id uuid NOT NULL REFERENCES public.delivery_shipments(id) ON DELETE RESTRICT,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'collected', 'remitted', 'reconciled', 'refunded', 'void')),
  payment_reference text,
  note text,
  recorded_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  collected_at timestamptz,
  remitted_at timestamptz,
  reconciled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS delivery_cod_settlements_shipment_idx
  ON public.delivery_cod_settlements (shipment_id, created_at DESC);
CREATE INDEX IF NOT EXISTS delivery_cod_settlements_status_idx
  ON public.delivery_cod_settlements (status, created_at DESC);

-- RLS: only authenticated staff/admin can operate delivery records.
-- Customer-facing tracking will use a scoped read-only RPC in a later phase;
-- do not expose recipient addresses or COD data through broad public SELECT.
ALTER TABLE public.delivery_couriers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_shipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_status_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_cod_settlements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "delivery couriers staff manage" ON public.delivery_couriers;
CREATE POLICY "delivery couriers staff manage"
ON public.delivery_couriers FOR ALL TO authenticated
USING (
  private.has_role((select auth.uid()), 'admin'::app_role)
  OR private.has_role((select auth.uid()), 'staff'::app_role)
)
WITH CHECK (
  private.has_role((select auth.uid()), 'admin'::app_role)
  OR private.has_role((select auth.uid()), 'staff'::app_role)
);

DROP POLICY IF EXISTS "delivery shipments staff manage" ON public.delivery_shipments;
CREATE POLICY "delivery shipments staff manage"
ON public.delivery_shipments FOR ALL TO authenticated
USING (
  private.has_role((select auth.uid()), 'admin'::app_role)
  OR private.has_role((select auth.uid()), 'staff'::app_role)
)
WITH CHECK (
  private.has_role((select auth.uid()), 'admin'::app_role)
  OR private.has_role((select auth.uid()), 'staff'::app_role)
);

DROP POLICY IF EXISTS "delivery status events staff manage" ON public.delivery_status_events;
CREATE POLICY "delivery status events staff manage"
ON public.delivery_status_events FOR ALL TO authenticated
USING (
  private.has_role((select auth.uid()), 'admin'::app_role)
  OR private.has_role((select auth.uid()), 'staff'::app_role)
)
WITH CHECK (
  private.has_role((select auth.uid()), 'admin'::app_role)
  OR private.has_role((select auth.uid()), 'staff'::app_role)
);

DROP POLICY IF EXISTS "delivery COD staff manage" ON public.delivery_cod_settlements;
CREATE POLICY "delivery COD staff manage"
ON public.delivery_cod_settlements FOR ALL TO authenticated
USING (
  private.has_role((select auth.uid()), 'admin'::app_role)
  OR private.has_role((select auth.uid()), 'staff'::app_role)
)
WITH CHECK (
  private.has_role((select auth.uid()), 'admin'::app_role)
  OR private.has_role((select auth.uid()), 'staff'::app_role)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.delivery_couriers TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.delivery_shipments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.delivery_status_events TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.delivery_cod_settlements TO authenticated;
REVOKE ALL ON public.delivery_couriers FROM anon;
REVOKE ALL ON public.delivery_shipments FROM anon;
REVOKE ALL ON public.delivery_status_events FROM anon;
REVOKE ALL ON public.delivery_cod_settlements FROM anon;

COMMENT ON TABLE public.delivery_couriers IS 'Courier/provider directory for MY CASE delivery operations.';
COMMENT ON TABLE public.delivery_shipments IS 'One row per physical parcel; supports split shipments for one order.';
COMMENT ON TABLE public.delivery_status_events IS 'Append-only delivery status timeline for each shipment.';
COMMENT ON TABLE public.delivery_cod_settlements IS 'COD collection and remittance ledger, separate from order payment transactions.';

NOTIFY pgrst, 'reload schema';
