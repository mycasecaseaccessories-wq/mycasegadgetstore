-- Delivery security hardening after test database privilege audit.
-- RLS remains the row-level authorization boundary; remove table-level bypass powers.
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.delivery_couriers FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.delivery_shipments FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.delivery_status_events FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.delivery_cod_settlements FROM authenticated;
REVOKE ALL ON public.delivery_couriers FROM anon;
REVOKE ALL ON public.delivery_shipments FROM anon;
REVOKE ALL ON public.delivery_status_events FROM anon;
REVOKE ALL ON public.delivery_cod_settlements FROM anon;
