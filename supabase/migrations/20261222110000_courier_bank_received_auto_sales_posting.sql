-- Post verified courier bank allocations into the linked order's payment history.
-- The existing bank allocation RPC already requires a verified receipt. This
-- extension makes that allocation and the order payment atomic and reversible.

CREATE TABLE IF NOT EXISTS public.courier_order_payment_links (
  bank_receipt_allocation_id uuid PRIMARY KEY
    REFERENCES public.courier_bank_receipt_allocations(id) ON DELETE RESTRICT,
  shipment_id uuid NOT NULL REFERENCES public.delivery_shipments(id) ON DELETE RESTRICT,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  payment_transaction_id uuid NOT NULL UNIQUE
    REFERENCES public.order_payment_transactions(id) ON DELETE RESTRICT,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  status text NOT NULL DEFAULT 'posted' CHECK (status IN ('posted','reversed')),
  posted_at timestamptz NOT NULL DEFAULT now(),
  reversed_at timestamptz,
  reversal_reason text,
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL
);

ALTER TABLE public.courier_order_payment_links ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "courier order payment links staff read" ON public.courier_order_payment_links;
CREATE POLICY "courier order payment links staff read"
  ON public.courier_order_payment_links FOR SELECT TO authenticated
  USING (private.has_role((select auth.uid()), 'admin'::app_role)
      OR private.has_role((select auth.uid()), 'staff'::app_role));
DROP POLICY IF EXISTS "courier order payment links staff insert" ON public.courier_order_payment_links;
CREATE POLICY "courier order payment links staff insert"
  ON public.courier_order_payment_links FOR INSERT TO authenticated
  WITH CHECK (private.has_role((select auth.uid()), 'admin'::app_role)
           OR private.has_role((select auth.uid()), 'staff'::app_role));
DROP POLICY IF EXISTS "courier order payment links staff update" ON public.courier_order_payment_links;
CREATE POLICY "courier order payment links staff update"
  ON public.courier_order_payment_links FOR UPDATE TO authenticated
  USING (private.has_role((select auth.uid()), 'admin'::app_role)
      OR private.has_role((select auth.uid()), 'staff'::app_role))
  WITH CHECK (private.has_role((select auth.uid()), 'admin'::app_role)
           OR private.has_role((select auth.uid()), 'staff'::app_role));
GRANT SELECT, INSERT, UPDATE ON public.courier_order_payment_links TO authenticated;
REVOKE ALL ON public.courier_order_payment_links FROM anon;
REVOKE DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.courier_order_payment_links FROM authenticated;

CREATE OR REPLACE FUNCTION public.allocate_courier_bank_receipt_to_shipment(
  p_bank_receipt_id uuid,
  p_remittance_allocation_id uuid,
  p_amount numeric,
  p_note text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public, private, pg_temp
AS $function$
DECLARE
  b public.courier_bank_receipts%ROWTYPE;
  a public.courier_remittance_allocations%ROWTYPE;
  r public.courier_remittances%ROWTYPE;
  s public.delivery_shipments%ROWTYPE;
  v_order public.orders%ROWTYPE;
  used_bank numeric;
  used_alloc numeric;
  aid uuid;
  payment_id uuid;
BEGIN
  IF NOT (private.has_role((select auth.uid()), 'admin'::app_role)
       OR private.has_role((select auth.uid()), 'staff'::app_role)) THEN
    RAISE EXCEPTION 'Admin or staff permission required';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Bank allocation must be greater than zero';
  END IF;

  SELECT * INTO b FROM public.courier_bank_receipts
  WHERE id=p_bank_receipt_id FOR UPDATE;
  IF NOT FOUND OR b.status <> 'verified' THEN
    RAISE EXCEPTION 'Verified bank receipt not found or access denied';
  END IF;

  SELECT * INTO a FROM public.courier_remittance_allocations
  WHERE id=p_remittance_allocation_id FOR UPDATE;
  IF NOT FOUND OR a.status <> 'active' THEN
    RAISE EXCEPTION 'Active shipment remittance allocation not found or access denied';
  END IF;

  SELECT * INTO r FROM public.courier_remittances
  WHERE id=a.remittance_id FOR UPDATE;
  IF NOT FOUND OR r.status <> 'recorded' THEN
    RAISE EXCEPTION 'Active remittance not found or access denied';
  END IF;

  SELECT * INTO s FROM public.delivery_shipments
  WHERE id=a.shipment_id FOR UPDATE;
  IF NOT FOUND OR s.order_id IS NULL THEN
    RAISE EXCEPTION 'Shipment is not linked to an order; bank allocation cannot be posted to Sales';
  END IF;
  SELECT * INTO v_order FROM public.orders WHERE id=s.order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Linked order not found'; END IF;

  IF b.currency_code <> r.currency_code THEN
    RAISE EXCEPTION 'Currency mismatch between bank receipt and remittance';
  END IF;

  SELECT coalesce(sum(amount),0) INTO used_bank
  FROM public.courier_bank_receipt_allocations
  WHERE bank_receipt_id=p_bank_receipt_id AND status='active';
  SELECT coalesce(sum(amount),0) INTO used_alloc
  FROM public.courier_bank_receipt_allocations
  WHERE remittance_allocation_id=p_remittance_allocation_id AND status='active';
  IF used_bank + p_amount > b.amount THEN
    RAISE EXCEPTION 'Allocation exceeds bank receipt available amount';
  END IF;
  IF used_alloc + p_amount > a.amount THEN
    RAISE EXCEPTION 'Allocation exceeds shipment remittance amount';
  END IF;

  INSERT INTO public.courier_bank_receipt_allocations(
    bank_receipt_id,remittance_id,remittance_allocation_id,amount,note
  ) VALUES (
    p_bank_receipt_id,r.id,p_remittance_allocation_id,p_amount,nullif(btrim(p_note),'')
  ) RETURNING id INTO aid;

  -- A balance payment updates order.payment_status, balance_amount and the
  -- order's payment transaction history. The RPC validates the remaining due.
  payment_id := public.record_preorder_payment(
    s.order_id,
    'balance',
    p_amount,
    NULL,
    'COURIER-BANK-ALLOCATION:' || aid::text,
    'Verified courier bank receipt allocation ' || aid::text
  );

  INSERT INTO public.courier_order_payment_links(
    bank_receipt_allocation_id,shipment_id,order_id,payment_transaction_id,amount
  ) VALUES (aid,s.id,s.order_id,payment_id,p_amount);

  INSERT INTO public.courier_financial_events(entity_type,entity_id,action,details)
  VALUES('bank_receipt_allocation',aid,'allocated_and_posted_to_order',jsonb_build_object(
    'bank_receipt_id',p_bank_receipt_id,
    'remittance_id',r.id,
    'remittance_allocation_id',p_remittance_allocation_id,
    'shipment_id',s.id,
    'order_id',s.order_id,
    'order_payment_transaction_id',payment_id,
    'amount',p_amount
  ));
  RETURN aid;
END
$function$;

CREATE OR REPLACE FUNCTION public.reverse_courier_bank_receipt_allocation(
  p_allocation_id uuid,
  p_reason text
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, private, pg_temp
AS $function$
DECLARE
  v public.courier_bank_receipt_allocations%ROWTYPE;
  link public.courier_order_payment_links%ROWTYPE;
  refund_id uuid;
BEGIN
  IF NOT (private.has_role((select auth.uid()), 'admin'::app_role)
       OR private.has_role((select auth.uid()), 'staff'::app_role)) THEN
    RAISE EXCEPTION 'Admin or staff permission required';
  END IF;
  IF nullif(btrim(p_reason),'') IS NULL THEN
    RAISE EXCEPTION 'Reversal reason is required';
  END IF;
  SELECT * INTO v FROM public.courier_bank_receipt_allocations
  WHERE id=p_allocation_id FOR UPDATE;
  IF NOT FOUND OR v.status <> 'active' THEN
    RAISE EXCEPTION 'Active bank allocation not found or access denied';
  END IF;

  SELECT * INTO link FROM public.courier_order_payment_links
  WHERE bank_receipt_allocation_id=p_allocation_id FOR UPDATE;
  IF FOUND AND link.status='posted' THEN
    refund_id := public.record_preorder_payment(
      link.order_id,
      'refund',
      link.amount,
      NULL,
      'COURIER-BANK-REVERSAL:' || p_allocation_id::text,
      'Reversal of verified courier bank allocation: ' || btrim(p_reason)
    );
    UPDATE public.courier_order_payment_links
    SET status='reversed', reversed_at=now(), reversal_reason=btrim(p_reason)
    WHERE bank_receipt_allocation_id=p_allocation_id;
  END IF;

  UPDATE public.courier_bank_receipt_allocations
  SET status='reversed',reversed_at=now(),reversed_by=auth.uid(),reversal_reason=btrim(p_reason)
  WHERE id=p_allocation_id;
  INSERT INTO public.courier_financial_events(entity_type,entity_id,action,reason,details)
  VALUES('bank_receipt_allocation',p_allocation_id,'reversed_and_order_payment_refunded',btrim(p_reason),
    jsonb_build_object('amount',v.amount,'bank_receipt_id',v.bank_receipt_id,
      'remittance_id',v.remittance_id,'order_payment_refund_transaction_id',refund_id));
  RETURN true;
END
$function$;

NOTIFY pgrst, 'reload schema';
