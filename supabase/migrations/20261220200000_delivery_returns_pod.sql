-- MY CASE Delivery Management — Phase 4: Returns, Exchanges & Proof of Delivery
-- Additive only. Apply to the dedicated test database first.

CREATE TABLE IF NOT EXISTS public.delivery_return_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  shipment_id uuid REFERENCES public.delivery_shipments(id) ON DELETE SET NULL,
  order_item_id uuid REFERENCES public.order_items(id) ON DELETE SET NULL,
  request_type text NOT NULL CHECK (request_type IN ('return','exchange')),
  reason text NOT NULL CHECK (length(btrim(reason)) > 0),
  customer_note text,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN (
    'requested','approved','rejected','pickup_scheduled','picked_up',
    'received','inspecting','exchange_processing','exchanged',
    'refund_pending','refunded','completed','cancelled'
  )),
  resolution_note text,
  requested_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  received_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS delivery_return_requests_order_idx
  ON public.delivery_return_requests(order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS delivery_return_requests_status_idx
  ON public.delivery_return_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS delivery_return_requests_shipment_idx
  ON public.delivery_return_requests(shipment_id);

CREATE TABLE IF NOT EXISTS public.delivery_proofs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id uuid NOT NULL UNIQUE REFERENCES public.delivery_shipments(id) ON DELETE RESTRICT,
  received_by text NOT NULL CHECK (length(btrim(received_by)) > 0),
  recipient_relation text,
  proof_image_url text,
  signature_image_url text,
  latitude numeric(10,7),
  longitude numeric(10,7),
  note text,
  delivered_at timestamptz NOT NULL DEFAULT now(),
  recorded_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT delivery_proofs_coordinates_pair CHECK (
    (latitude IS NULL AND longitude IS NULL) OR
    (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
  ),
  CONSTRAINT delivery_proofs_evidence_present CHECK (
    proof_image_url IS NOT NULL OR signature_image_url IS NOT NULL OR length(btrim(received_by)) > 0
  )
);
CREATE INDEX IF NOT EXISTS delivery_proofs_delivered_idx
  ON public.delivery_proofs(delivered_at DESC);

ALTER TABLE public.delivery_return_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_proofs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "delivery returns staff manage" ON public.delivery_return_requests;
CREATE POLICY "delivery returns staff manage"
ON public.delivery_return_requests FOR ALL TO authenticated
USING (
  private.has_role((select auth.uid()), 'admin'::app_role)
  OR private.has_role((select auth.uid()), 'staff'::app_role)
)
WITH CHECK (
  private.has_role((select auth.uid()), 'admin'::app_role)
  OR private.has_role((select auth.uid()), 'staff'::app_role)
);

DROP POLICY IF EXISTS "delivery proofs staff read" ON public.delivery_proofs;
CREATE POLICY "delivery proofs staff read"
ON public.delivery_proofs FOR SELECT TO authenticated
USING (
  private.has_role((select auth.uid()), 'admin'::app_role)
  OR private.has_role((select auth.uid()), 'staff'::app_role)
);
DROP POLICY IF EXISTS "delivery proofs staff insert" ON public.delivery_proofs;
CREATE POLICY "delivery proofs staff insert"
ON public.delivery_proofs FOR INSERT TO authenticated
WITH CHECK (
  private.has_role((select auth.uid()), 'admin'::app_role)
  OR private.has_role((select auth.uid()), 'staff'::app_role)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.delivery_return_requests TO authenticated;
GRANT SELECT, INSERT ON public.delivery_proofs TO authenticated;
REVOKE ALL ON public.delivery_return_requests FROM anon;
REVOKE ALL ON public.delivery_proofs FROM anon;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.delivery_proofs FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.delivery_return_requests FROM authenticated;

COMMENT ON TABLE public.delivery_return_requests IS 'Staff-managed return and exchange requests linked to MY CASE orders and shipments.';
COMMENT ON TABLE public.delivery_proofs IS 'Immutable proof-of-delivery records; staff can read and insert but not update or delete.';
NOTIFY pgrst, 'reload schema';
