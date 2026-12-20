-- Phase C: auditable supplier payment ledger.
CREATE TABLE IF NOT EXISTS public.purchase_order_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_order_id uuid NOT NULL REFERENCES public.purchase_orders(id) ON DELETE CASCADE,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  paid_at date NOT NULL DEFAULT CURRENT_DATE,
  note text,
  recorded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS purchase_order_payments_po_date_idx
  ON public.purchase_order_payments(purchase_order_id, paid_at DESC, created_at DESC);

ALTER TABLE public.purchase_order_payments ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.purchase_order_payments TO authenticated;

DROP POLICY IF EXISTS "staff read purchase order payments" ON public.purchase_order_payments;
CREATE POLICY "staff read purchase order payments"
  ON public.purchase_order_payments FOR SELECT TO authenticated
  USING (
    private.has_role((SELECT auth.uid()), 'admin'::public.app_role)
    OR private.has_role((SELECT auth.uid()), 'staff'::public.app_role)
  );

CREATE OR REPLACE FUNCTION private.record_purchase_order_payment(
  p_purchase_order_id uuid,
  p_amount numeric,
  p_paid_at date,
  p_note text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_total numeric;
  v_paid numeric;
  v_remaining numeric;
  v_payment_id uuid;
  v_po_no integer;
  v_supplier text;
  v_status text;
BEGIN
  IF v_uid IS NULL OR NOT (
    private.has_role(v_uid, 'admin'::public.app_role)
    OR private.has_role(v_uid, 'staff'::public.app_role)
  ) THEN
    RAISE EXCEPTION 'Admin or staff permission required';
  END IF;
  IF p_purchase_order_id IS NULL OR p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Enter a valid payment amount';
  END IF;
  IF p_paid_at IS NULL THEN RAISE EXCEPTION 'Payment date is required'; END IF;

  SELECT total, paid_amount, po_no, supplier_name
    INTO v_total, v_paid, v_po_no, v_supplier
  FROM public.purchase_orders
  WHERE id = p_purchase_order_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Purchase order not found'; END IF;

  v_remaining := GREATEST(0, COALESCE(v_total, 0) - COALESCE(v_paid, 0));
  IF p_amount > v_remaining THEN
    RAISE EXCEPTION 'Payment exceeds outstanding balance (%)', v_remaining;
  END IF;

  INSERT INTO public.purchase_order_payments
    (purchase_order_id, amount, paid_at, note, recorded_by)
  VALUES
    (p_purchase_order_id, round(p_amount, 2), p_paid_at, NULLIF(btrim(COALESCE(p_note, '')), ''), v_uid)
  RETURNING id INTO v_payment_id;

  v_paid := COALESCE(v_paid, 0) + round(p_amount, 2);
  v_status := CASE
    WHEN v_paid >= v_total THEN 'paid'
    WHEN v_paid > 0 THEN 'partial'
    ELSE 'unpaid'
  END;

  UPDATE public.purchase_orders
  SET paid_amount = v_paid,
      payment_status = v_status,
      updated_at = now()
  WHERE id = p_purchase_order_id;

  INSERT INTO public.activity_logs
    (user_id, user_name, action, entity_type, entity_id, summary, metadata)
  VALUES
    (v_uid, NULLIF(auth.jwt() ->> 'email', ''), 'purchase.payment', 'purchase_order', p_purchase_order_id::text,
     format('Supplier payment · PO #%s · %s', v_po_no, round(p_amount, 2)),
     jsonb_build_object(
       'purchase_order_id', p_purchase_order_id,
       'purchase_order_no', v_po_no,
       'supplier_name', v_supplier,
       'amount', round(p_amount, 2),
       'paid_total', v_paid,
       'outstanding', GREATEST(0, v_total - v_paid),
       'paid_at', p_paid_at
     ));

  RETURN v_payment_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_purchase_order_payment(
  p_purchase_order_id uuid,
  p_amount numeric,
  p_paid_at date,
  p_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE sql
SET search_path = ''
AS $function$
  SELECT private.record_purchase_order_payment(p_purchase_order_id, p_amount, p_paid_at, p_note);
$function$;

REVOKE ALL ON FUNCTION public.record_purchase_order_payment(uuid, numeric, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_purchase_order_payment(uuid, numeric, date, text) TO authenticated;
REVOKE ALL ON FUNCTION private.record_purchase_order_payment(uuid, numeric, date, text) FROM PUBLIC, anon, authenticated;
