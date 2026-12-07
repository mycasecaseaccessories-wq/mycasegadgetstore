-- Public order tracking without exposing the service-role key to the web runtime.
-- The callable public wrapper is SECURITY INVOKER; its narrowly scoped read-only
-- helper lives in a schema that is not exposed through the Supabase REST API.
CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC;
GRANT USAGE ON SCHEMA app_private TO anon, authenticated;

CREATE OR REPLACE FUNCTION app_private.track_preorder_order(
  p_phone text,
  p_order_no integer
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, app_private
AS $function$
DECLARE
  v_orders jsonb;
BEGIN
  IF p_phone IS NULL
    OR length(btrim(p_phone)) < 7
    OR length(btrim(p_phone)) > 32
    OR p_order_no IS NULL
    OR p_order_no <= 0 THEN
    RAISE EXCEPTION 'Invalid tracking details';
  END IF;

  SELECT COALESCE(jsonb_agg(q.order_json ORDER BY q.created_at DESC), '[]'::jsonb)
  INTO v_orders
  FROM (
    SELECT
      o.created_at,
      jsonb_build_object(
        'id', o.id,
        'order_no', o.order_no,
        'status', o.status,
        'payment_status', o.payment_status,
        'total', o.total,
        'created_at', o.created_at,
        'items', COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', oi.id,
              'product_name', oi.product_name,
              'quantity', oi.quantity,
              'line_total', oi.line_total,
              'fulfillment_type', oi.fulfillment_type,
              'estimated_arrival', oi.estimated_arrival,
              'deposit_required', oi.deposit_required,
              'fulfillment', COALESCE((
                SELECT jsonb_agg(jsonb_build_object(
                  'status', pf.status,
                  'shipping_provider', pf.shipping_provider,
                  'tracking_number', pf.tracking_number,
                  'shipped_at', pf.shipped_at,
                  'delivered_at', pf.delivered_at
                ))
                FROM public.preorder_fulfillments pf
                WHERE pf.order_item_id = oi.id
              ), '[]'::jsonb),
              'shortage_resolutions', COALESCE((
                SELECT jsonb_agg(jsonb_build_object(
                  'id', sr.id,
                  'status', sr.status,
                  'resolution_type', sr.resolution_type,
                  'shortage_quantity', sr.shortage_quantity,
                  'refund_amount', sr.refund_amount,
                  'alternative_product_name', sr.alternative_product_name,
                  'alternative_variant', sr.alternative_variant,
                  'customer_note', sr.customer_note
                ))
                FROM public.preorder_shortage_resolutions sr
                WHERE sr.order_item_id = oi.id
              ), '[]'::jsonb)
            )
            ORDER BY oi.created_at
          )
          FROM public.order_items oi
          WHERE oi.order_id = o.id
        ), '[]'::jsonb)
      ) AS order_json
    FROM public.orders o
    WHERE o.customer_phone = btrim(p_phone)
      AND o.order_no = p_order_no
  ) q;

  RETURN jsonb_build_object('orders', v_orders);
END;
$function$;

REVOKE ALL ON FUNCTION app_private.track_preorder_order(text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.track_preorder_order(text, integer) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.track_preorder_order(
  p_phone text,
  p_order_no integer
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO public, app_private
AS $function$
  SELECT app_private.track_preorder_order(p_phone, p_order_no);
$function$;

REVOKE ALL ON FUNCTION public.track_preorder_order(text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.track_preorder_order(text, integer) TO anon, authenticated;
