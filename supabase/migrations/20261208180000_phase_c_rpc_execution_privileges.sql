-- The public RPC wrappers are SECURITY INVOKER. Grant their authenticated
-- callers permission to invoke the private SECURITY DEFINER implementation;
-- each implementation performs its own role check.
GRANT USAGE ON SCHEMA private TO authenticated;

GRANT EXECUTE ON FUNCTION private.set_opening_inventory_cost(uuid, uuid, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION private.adjust_inventory_stock(uuid, uuid, integer, integer, integer, text, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.record_purchase_order_payment(uuid, numeric, date, text) TO authenticated;
