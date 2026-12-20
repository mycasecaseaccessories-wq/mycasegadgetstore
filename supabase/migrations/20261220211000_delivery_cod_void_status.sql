-- Permit void COD settlements to mirror their state on the shipment.
ALTER TABLE public.delivery_shipments
  DROP CONSTRAINT IF EXISTS delivery_shipments_cod_status_check;
ALTER TABLE public.delivery_shipments
  ADD CONSTRAINT delivery_shipments_cod_status_check
  CHECK (cod_status IN ('not_required','pending','collected','remitted','reconciled','refunded','void'));
