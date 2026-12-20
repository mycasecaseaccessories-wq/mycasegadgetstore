-- Applied to Production on 2026-12-08.
-- Restrict guest order creation to the dedicated guest checkout RPC.
REVOKE EXECUTE ON FUNCTION public.create_order_with_items(text, text, text, numeric, numeric, jsonb, integer) FROM anon;

-- Keep this storefront helper under caller privileges.
ALTER FUNCTION public.get_active_sale_for_item(uuid, uuid, numeric) SECURITY INVOKER;
ALTER FUNCTION public.get_active_sale_for_item(uuid, uuid, numeric) SET search_path = public;

-- Trigger functions are invoked by their owning triggers, not directly by API roles.
REVOKE EXECUTE ON FUNCTION public.set_sale_campaign_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_purchase_order_receipt_status() FROM PUBLIC, anon, authenticated;

-- Pin trigger function name resolution.
ALTER FUNCTION public.prevent_received_line_reversal() SET search_path = public, pg_temp;
