-- Tighten semantic validation for deposit and full-payment entries.
CREATE OR REPLACE FUNCTION public.record_preorder_payment(
  p_order_id uuid,
  p_payment_kind text,
  p_amount numeric,
  p_payment_method_id uuid DEFAULT NULL,
  p_reference text DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public, private
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_order public.orders%ROWTYPE;
  v_paid numeric(14,2) := 0;
  v_net_paid numeric(14,2) := 0;
  v_deposit_total numeric(14,2) := 0;
  v_deposit_remaining numeric(14,2) := 0;
  v_item record;
  v_item_deposit numeric(14,2);
  v_transaction_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT (
    private.has_role(v_uid, 'admin'::app_role)
    OR private.has_role(v_uid, 'staff'::app_role)
  ) THEN
    RAISE EXCEPTION 'Admin or staff permission required';
  END IF;

  IF p_payment_kind NOT IN ('deposit', 'balance', 'full', 'refund') THEN
    RAISE EXCEPTION 'Invalid payment type';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF p_payment_method_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.payment_methods
    WHERE id = p_payment_method_id AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Selected payment method is unavailable';
  END IF;

  SELECT COALESCE(SUM(
    CASE WHEN payment_kind = 'refund' THEN -amount ELSE amount END
  ), 0)
  INTO v_paid
  FROM public.order_payment_transactions
  WHERE order_id = p_order_id;

  IF p_payment_kind = 'deposit'
    AND p_amount > GREATEST(0, COALESCE(v_order.deposit_total, 0) - LEAST(v_paid, COALESCE(v_order.deposit_total, 0))) THEN
    RAISE EXCEPTION 'Deposit exceeds the remaining required deposit';
  END IF;
  IF p_payment_kind = 'full'
    AND ABS(p_amount - GREATEST(0, v_order.total - v_paid)) > 0.01 THEN
    RAISE EXCEPTION 'Full payment must settle the remaining order balance';
  END IF;

  IF p_payment_kind = 'refund' THEN
    IF p_amount > v_paid THEN
      RAISE EXCEPTION 'Refund cannot exceed the amount already paid';
    END IF;
    v_net_paid := GREATEST(0, v_paid - p_amount);
  ELSE
    IF p_amount > GREATEST(0, v_order.total - v_paid) THEN
      RAISE EXCEPTION 'Payment exceeds the remaining order balance';
    END IF;
    v_net_paid := v_paid + p_amount;
  END IF;

  INSERT INTO public.order_payment_transactions (
    order_id, payment_kind, amount, payment_method_id, reference, note, recorded_by
  ) VALUES (
    p_order_id, p_payment_kind, p_amount, p_payment_method_id,
    NULLIF(BTRIM(p_reference), ''), NULLIF(BTRIM(p_note), ''), v_uid
  ) RETURNING id INTO v_transaction_id;

  v_deposit_total := GREATEST(0, COALESCE(v_order.deposit_total, 0));
  v_deposit_remaining := LEAST(v_net_paid, v_deposit_total);

  -- Allocate paid deposit against preorder line items without exceeding each
  -- line's required deposit. Any balance payment remains at order level.
  FOR v_item IN
    SELECT id, COALESCE(deposit_required, 0) AS deposit_required
    FROM public.order_items
    WHERE order_id = p_order_id
    ORDER BY created_at, id
    FOR UPDATE
  LOOP
    v_item_deposit := LEAST(v_item.deposit_required, v_deposit_remaining);
    UPDATE public.order_items
    SET deposit_paid = v_item_deposit
    WHERE id = v_item.id;
    v_deposit_remaining := GREATEST(0, v_deposit_remaining - v_item_deposit);
  END LOOP;

  UPDATE public.orders
  SET
    deposit_paid = LEAST(v_net_paid, v_deposit_total),
    balance_amount = GREATEST(0, total - v_net_paid),
    payment_status = CASE
      WHEN v_net_paid >= total THEN 'paid'
      WHEN v_net_paid > 0 THEN 'partial'
      WHEN p_payment_kind = 'refund' THEN 'refunded'
      ELSE 'unpaid'
    END,
    deposit_status = CASE
      WHEN v_deposit_total = 0 OR LEAST(v_net_paid, v_deposit_total) >= v_deposit_total THEN 'paid'
      WHEN LEAST(v_net_paid, v_deposit_total) > 0 THEN 'partial'
      ELSE 'unpaid'
    END,
    updated_at = now()
  WHERE id = p_order_id;

  RETURN v_transaction_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.record_preorder_payment(uuid, text, numeric, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_preorder_payment(uuid, text, numeric, uuid, text, text) TO authenticated;
