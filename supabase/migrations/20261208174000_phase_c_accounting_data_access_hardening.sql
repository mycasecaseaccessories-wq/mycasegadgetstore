-- Ensure accounting cost and supplier payment ledgers are never publicly readable.
REVOKE ALL ON TABLE public.inventory_costs FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.order_item_costs FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.purchase_order_payments FROM PUBLIC, anon;

GRANT SELECT ON TABLE public.inventory_costs TO authenticated;
GRANT SELECT ON TABLE public.order_item_costs TO authenticated;
GRANT SELECT ON TABLE public.purchase_order_payments TO authenticated;
