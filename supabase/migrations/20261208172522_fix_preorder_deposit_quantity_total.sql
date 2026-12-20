-- Correct preorder deposit aggregation for multi-quantity order lines.
-- deposit_required is a per-unit amount, so total required deposit multiplies by quantity.
CREATE OR REPLACE FUNCTION public.finalize_order_payment_details(p_order_id uuid, p_payment_method_id uuid DEFAULT NULL::uuid, p_guest_capability text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'extensions'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_deposit_total numeric := 0;
  v_digest text;
BEGIN
  IF p_payment_method_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.payment_methods WHERE id = p_payment_method_id AND is_active
  ) THEN
    RAISE EXCEPTION 'Selected payment method is unavailable';
  END IF;

  IF v_uid IS NULL THEN
    IF p_guest_capability IS NULL OR length(p_guest_capability) < 32 THEN
      RAISE EXCEPTION 'Order not found';
    END IF;
    SELECT guest_payment_capability_digest INTO v_digest
    FROM public.orders
    WHERE id = p_order_id
      AND user_id IS NULL
      AND status = 'pending'
      AND payment_status IN ('unpaid', 'partial')
      AND guest_payment_capability_digest IS NOT NULL;
    IF NOT FOUND OR NOT extensions.digest(p_guest_capability, 'sha256') = decode(v_digest, 'hex') THEN
      RAISE EXCEPTION 'Order not found';
    END IF;
  ELSE
    IF NOT EXISTS (
      SELECT 1 FROM public.orders
      WHERE id = p_order_id AND user_id = v_uid
        AND status = 'pending' AND payment_status IN ('unpaid', 'partial')
    ) THEN
      RAISE EXCEPTION 'Order not found';
    END IF;
  END IF;

  SELECT COALESCE(SUM(deposit_required * quantity), 0)
  INTO v_deposit_total
  FROM public.order_items
  WHERE order_id = p_order_id;

  UPDATE public.orders
  SET payment_method_id = p_payment_method_id,
      deposit_total = v_deposit_total,
      deposit_status = CASE WHEN v_deposit_total > 0 THEN 'unpaid' ELSE 'paid' END,
      updated_at = now()
  WHERE id = p_order_id
    AND status = 'pending'
    AND payment_status IN ('unpaid', 'partial');
END;
$function$

