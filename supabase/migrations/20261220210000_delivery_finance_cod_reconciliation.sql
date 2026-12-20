-- MY CASE Delivery Management Phase 5: COD remittance, reconciliation and courier payouts.
-- Additive schema and SECURITY INVOKER operations. Test database first.

ALTER TABLE public.delivery_cod_settlements
  ADD COLUMN IF NOT EXISTS remitted_amount numeric(14,2),
  ADD COLUMN IF NOT EXISTS courier_fee_deducted numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reconciled_amount numeric(14,2),
  ADD COLUMN IF NOT EXISTS variance_amount numeric(14,2),
  ADD COLUMN IF NOT EXISTS reconciliation_note text,
  ADD COLUMN IF NOT EXISTS reconciled_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.delivery_cod_settlements
  DROP CONSTRAINT IF EXISTS delivery_cod_settlements_amounts_nonnegative;
ALTER TABLE public.delivery_cod_settlements
  ADD CONSTRAINT delivery_cod_settlements_amounts_nonnegative
  CHECK (
    amount > 0 AND courier_fee_deducted >= 0
    AND (remitted_amount IS NULL OR remitted_amount >= 0)
    AND (reconciled_amount IS NULL OR reconciled_amount >= 0)
  );

CREATE UNIQUE INDEX IF NOT EXISTS delivery_cod_one_active_settlement_per_shipment
  ON public.delivery_cod_settlements(shipment_id)
  WHERE status <> 'void';

CREATE TABLE IF NOT EXISTS public.delivery_cod_settlement_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_id uuid NOT NULL REFERENCES public.delivery_cod_settlements(id) ON DELETE RESTRICT,
  previous_status text,
  new_status text NOT NULL CHECK (new_status IN ('collected','remitted','reconciled','refunded','void')),
  remitted_amount numeric(14,2),
  courier_fee_deducted numeric(14,2),
  reconciled_amount numeric(14,2),
  variance_amount numeric(14,2),
  payment_reference text,
  note text,
  changed_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS delivery_cod_events_settlement_idx
  ON public.delivery_cod_settlement_events(settlement_id,created_at DESC);

CREATE TABLE IF NOT EXISTS public.delivery_courier_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  courier_id uuid NOT NULL REFERENCES public.delivery_couriers(id) ON DELETE RESTRICT,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  period_start date,
  period_end date,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','void')),
  payment_reference text,
  note text,
  paid_at timestamptz,
  recorded_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT delivery_courier_payout_period_check CHECK (
    period_start IS NULL OR period_end IS NULL OR period_end >= period_start
  )
);
CREATE INDEX IF NOT EXISTS delivery_courier_payouts_courier_idx
  ON public.delivery_courier_payouts(courier_id,created_at DESC);
CREATE INDEX IF NOT EXISTS delivery_courier_payouts_status_idx
  ON public.delivery_courier_payouts(status,created_at DESC);

ALTER TABLE public.delivery_cod_settlement_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_courier_payouts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "delivery cod events staff read" ON public.delivery_cod_settlement_events;
CREATE POLICY "delivery cod events staff read" ON public.delivery_cod_settlement_events
  FOR SELECT TO authenticated
  USING (private.has_role((select auth.uid()),'admin'::app_role)
      OR private.has_role((select auth.uid()),'staff'::app_role));
DROP POLICY IF EXISTS "delivery cod events staff insert" ON public.delivery_cod_settlement_events;
CREATE POLICY "delivery cod events staff insert" ON public.delivery_cod_settlement_events
  FOR INSERT TO authenticated
  WITH CHECK (private.has_role((select auth.uid()),'admin'::app_role)
           OR private.has_role((select auth.uid()),'staff'::app_role));

DROP POLICY IF EXISTS "delivery courier payouts staff manage" ON public.delivery_courier_payouts;
CREATE POLICY "delivery courier payouts staff manage" ON public.delivery_courier_payouts
  FOR ALL TO authenticated
  USING (private.has_role((select auth.uid()),'admin'::app_role)
      OR private.has_role((select auth.uid()),'staff'::app_role))
  WITH CHECK (private.has_role((select auth.uid()),'admin'::app_role)
           OR private.has_role((select auth.uid()),'staff'::app_role));

GRANT SELECT, INSERT ON public.delivery_cod_settlement_events TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.delivery_courier_payouts TO authenticated;
REVOKE ALL ON public.delivery_cod_settlement_events FROM anon;
REVOKE ALL ON public.delivery_courier_payouts FROM anon;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.delivery_cod_settlement_events FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.delivery_courier_payouts FROM authenticated;

CREATE OR REPLACE FUNCTION public.record_delivery_cod_collection(
  p_shipment_id uuid,
  p_amount numeric,
  p_payment_reference text DEFAULT NULL,
  p_note text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER
SET search_path=public,pg_temp
AS $$
DECLARE v_shipment public.delivery_shipments%ROWTYPE; v_id uuid;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'COD amount must be greater than zero'; END IF;
  SELECT * INTO v_shipment FROM public.delivery_shipments WHERE id=p_shipment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Shipment not found or access denied'; END IF;
  IF v_shipment.status <> 'delivered' THEN RAISE EXCEPTION 'COD can only be collected after delivery is marked delivered'; END IF;
  IF v_shipment.cod_amount <= 0 OR p_amount <> v_shipment.cod_amount THEN
    RAISE EXCEPTION 'Collected COD must match the shipment COD amount';
  END IF;
  INSERT INTO public.delivery_cod_settlements(
    shipment_id,amount,status,payment_reference,note,collected_at
  ) VALUES (
    p_shipment_id,p_amount,'collected',nullif(btrim(p_payment_reference),''),nullif(btrim(p_note),''),now()
  ) RETURNING id INTO v_id;
  UPDATE public.delivery_shipments SET cod_status='collected',updated_at=now() WHERE id=p_shipment_id;
  INSERT INTO public.delivery_cod_settlement_events(settlement_id,new_status,payment_reference,note)
  VALUES(v_id,'collected',nullif(btrim(p_payment_reference),''),nullif(btrim(p_note),''));
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.transition_delivery_cod_settlement(
  p_settlement_id uuid,
  p_new_status text,
  p_remitted_amount numeric DEFAULT NULL,
  p_courier_fee_deducted numeric DEFAULT 0,
  p_reconciled_amount numeric DEFAULT NULL,
  p_payment_reference text DEFAULT NULL,
  p_note text DEFAULT NULL
) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER
SET search_path=public,pg_temp
AS $$
DECLARE v_row public.delivery_cod_settlements%ROWTYPE; v_variance numeric(14,2);
BEGIN
  SELECT * INTO v_row FROM public.delivery_cod_settlements WHERE id=p_settlement_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'COD settlement not found or access denied'; END IF;

  IF v_row.status='collected' AND p_new_status='remitted' THEN
    IF p_remitted_amount IS NULL OR p_remitted_amount < 0 OR p_courier_fee_deducted < 0
       OR p_remitted_amount + p_courier_fee_deducted > v_row.amount THEN
      RAISE EXCEPTION 'Remitted amount and courier fee must be non-negative and cannot exceed collected COD';
    END IF;
    UPDATE public.delivery_cod_settlements SET
      status='remitted', remitted_amount=p_remitted_amount,
      courier_fee_deducted=p_courier_fee_deducted,
      payment_reference=coalesce(nullif(btrim(p_payment_reference),''),payment_reference),
      note=coalesce(nullif(btrim(p_note),''),note), remitted_at=now(), updated_at=now()
    WHERE id=p_settlement_id;
    UPDATE public.delivery_shipments SET cod_status='remitted',updated_at=now() WHERE id=v_row.shipment_id;
    INSERT INTO public.delivery_cod_settlement_events(
      settlement_id,previous_status,new_status,remitted_amount,courier_fee_deducted,payment_reference,note
    ) VALUES(p_settlement_id,'collected','remitted',p_remitted_amount,p_courier_fee_deducted,
      nullif(btrim(p_payment_reference),''),nullif(btrim(p_note),''));
    RETURN true;
  ELSIF v_row.status='remitted' AND p_new_status='reconciled' THEN
    IF p_reconciled_amount IS NULL OR p_reconciled_amount < 0 THEN
      RAISE EXCEPTION 'Actual reconciled amount is required and must be non-negative';
    END IF;
    v_variance := round(v_row.amount - p_reconciled_amount - v_row.courier_fee_deducted,2);
    IF v_variance <> 0 AND nullif(btrim(p_note),'') IS NULL THEN
      RAISE EXCEPTION 'A reconciliation note is required when there is a COD variance';
    END IF;
    UPDATE public.delivery_cod_settlements SET
      status='reconciled',reconciled_amount=p_reconciled_amount,variance_amount=v_variance,
      reconciliation_note=nullif(btrim(p_note),''),reconciled_by=auth.uid(),
      payment_reference=coalesce(nullif(btrim(p_payment_reference),''),payment_reference),
      reconciled_at=now(),updated_at=now()
    WHERE id=p_settlement_id;
    UPDATE public.delivery_shipments SET cod_status='reconciled',updated_at=now() WHERE id=v_row.shipment_id;
    INSERT INTO public.delivery_cod_settlement_events(
      settlement_id,previous_status,new_status,remitted_amount,courier_fee_deducted,
      reconciled_amount,variance_amount,payment_reference,note
    ) VALUES(p_settlement_id,'remitted','reconciled',v_row.remitted_amount,v_row.courier_fee_deducted,
      p_reconciled_amount,v_variance,nullif(btrim(p_payment_reference),''),nullif(btrim(p_note),''));
    RETURN true;
  ELSIF v_row.status IN ('collected','remitted') AND p_new_status IN ('refunded','void') THEN
    UPDATE public.delivery_cod_settlements SET status=p_new_status,
      note=coalesce(nullif(btrim(p_note),''),note),updated_at=now() WHERE id=p_settlement_id;
    UPDATE public.delivery_shipments SET cod_status=p_new_status,updated_at=now() WHERE id=v_row.shipment_id;
    INSERT INTO public.delivery_cod_settlement_events(settlement_id,previous_status,new_status,note)
    VALUES(p_settlement_id,v_row.status,p_new_status,nullif(btrim(p_note),''));
    RETURN true;
  ELSE
    RAISE EXCEPTION 'Invalid COD settlement transition: % -> %',v_row.status,p_new_status;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.transition_delivery_courier_payout(
  p_payout_id uuid,p_new_status text,p_payment_reference text DEFAULT NULL,p_note text DEFAULT NULL
) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER
SET search_path=public,pg_temp
AS $$
DECLARE v_status text;
BEGIN
  SELECT status INTO v_status FROM public.delivery_courier_payouts WHERE id=p_payout_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Courier payout not found or access denied'; END IF;
  IF v_status='pending' AND p_new_status IN ('paid','void') THEN
    UPDATE public.delivery_courier_payouts SET status=p_new_status,
      payment_reference=coalesce(nullif(btrim(p_payment_reference),''),payment_reference),
      note=coalesce(nullif(btrim(p_note),''),note),
      paid_at=CASE WHEN p_new_status='paid' THEN now() ELSE paid_at END,updated_at=now()
    WHERE id=p_payout_id;
    RETURN true;
  END IF;
  RAISE EXCEPTION 'Invalid courier payout transition: % -> %',v_status,p_new_status;
END;
$$;

REVOKE ALL ON FUNCTION public.record_delivery_cod_collection(uuid,numeric,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_delivery_cod_collection(uuid,numeric,text,text) TO authenticated;
REVOKE ALL ON FUNCTION public.transition_delivery_cod_settlement(uuid,text,numeric,numeric,numeric,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transition_delivery_cod_settlement(uuid,text,numeric,numeric,numeric,text,text) TO authenticated;
REVOKE ALL ON FUNCTION public.transition_delivery_courier_payout(uuid,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transition_delivery_courier_payout(uuid,text,text,text) TO authenticated;

COMMENT ON TABLE public.delivery_cod_settlement_events IS 'Append-only audit trail for COD collection, remittance and reconciliation.';
COMMENT ON TABLE public.delivery_courier_payouts IS 'Courier fee and service payouts, kept separate from customer COD collections.';
NOTIFY pgrst,'reload schema';
