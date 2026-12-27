-- Allow courier shipments entered manually without an associated sales order.
-- Financial posting remains shipment/remittance based; no Order Payment is created
-- unless a real order_id is explicitly linked.
alter table public.delivery_shipments
  alter column order_id drop not null;

comment on column public.delivery_shipments.order_id is
  'Optional sales order link. NULL is valid for manually entered courier shipments.';
