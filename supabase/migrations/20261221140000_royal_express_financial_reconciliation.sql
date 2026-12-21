-- Royal Express COD remittance and bank reconciliation (additive).
-- Existing COD settlement and payout ledgers remain intact.
ALTER TABLE public.delivery_cod_settlements
  ADD COLUMN IF NOT EXISTS other_approved_deductions numeric(14,2) NOT NULL DEFAULT 0
    CHECK (other_approved_deductions >= 0),
  ADD COLUMN IF NOT EXISTS actual_delivery_fee numeric(14,2),
  ADD COLUMN IF NOT EXISTS currency_code text NOT NULL DEFAULT 'MMK'
    CHECK (length(currency_code) = 3);

CREATE TABLE IF NOT EXISTS public.courier_remittances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  courier_id uuid NOT NULL REFERENCES public.delivery_couriers(id) ON DELETE RESTRICT,
  remittance_reference text,
  transfer_reference text,
  transfer_date date NOT NULL DEFAULT current_date,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  currency_code text NOT NULL DEFAULT 'MMK' CHECK (length(currency_code) = 3),
  payment_channel text,
  status text NOT NULL DEFAULT 'recorded' CHECK (status IN ('recorded','void')),
  evidence_path text,
  notes text,
  recorded_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  void_reason text
);
CREATE UNIQUE INDEX IF NOT EXISTS courier_remittances_courier_reference_uidx
  ON public.courier_remittances(courier_id, remittance_reference)
  WHERE remittance_reference IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS courier_remittances_transfer_reference_uidx
  ON public.courier_remittances(courier_id, transfer_reference)
  WHERE transfer_reference IS NOT NULL;
CREATE INDEX IF NOT EXISTS courier_remittances_date_idx
  ON public.courier_remittances(transfer_date DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS public.courier_remittance_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  remittance_id uuid NOT NULL REFERENCES public.courier_remittances(id) ON DELETE RESTRICT,
  shipment_id uuid NOT NULL REFERENCES public.delivery_shipments(id) ON DELETE RESTRICT,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','reversed')),
  note text,
  allocated_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  reversed_at timestamptz,
  reversed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reversal_reason text
);
CREATE INDEX IF NOT EXISTS courier_remittance_allocations_shipment_idx
  ON public.courier_remittance_allocations(shipment_id, created_at DESC);
CREATE INDEX IF NOT EXISTS courier_remittance_allocations_remittance_idx
  ON public.courier_remittance_allocations(remittance_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.courier_bank_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_account_name text,
  bank_account_reference text,
  transaction_reference text,
  received_at timestamptz NOT NULL DEFAULT now(),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  currency_code text NOT NULL DEFAULT 'MMK' CHECK (length(currency_code) = 3),
  status text NOT NULL DEFAULT 'unverified' CHECK (status IN ('unverified','verified','disputed','void')),
  evidence_path text,
  notes text,
  recorded_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS courier_bank_receipts_transaction_ref_uidx
  ON public.courier_bank_receipts(transaction_reference)
  WHERE transaction_reference IS NOT NULL;
CREATE INDEX IF NOT EXISTS courier_bank_receipts_received_idx
  ON public.courier_bank_receipts(received_at DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS public.courier_bank_receipt_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_receipt_id uuid NOT NULL REFERENCES public.courier_bank_receipts(id) ON DELETE RESTRICT,
  remittance_id uuid NOT NULL REFERENCES public.courier_remittances(id) ON DELETE RESTRICT,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','reversed')),
  note text,
  allocated_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  reversed_at timestamptz,
  reversed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reversal_reason text
);
CREATE INDEX IF NOT EXISTS courier_bank_receipt_allocations_remittance_idx
  ON public.courier_bank_receipt_allocations(remittance_id, created_at DESC);
CREATE INDEX IF NOT EXISTS courier_bank_receipt_allocations_receipt_idx
  ON public.courier_bank_receipt_allocations(bank_receipt_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.courier_financial_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL CHECK (entity_type IN ('remittance','remittance_allocation','bank_receipt','bank_receipt_allocation')),
  entity_id uuid NOT NULL,
  action text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  reason text,
  actor_id uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS courier_financial_events_entity_idx
  ON public.courier_financial_events(entity_type, entity_id, created_at DESC);

ALTER TABLE public.courier_remittances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courier_remittance_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courier_bank_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courier_bank_receipt_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courier_financial_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "courier remittances staff manage" ON public.courier_remittances;
CREATE POLICY "courier remittances staff manage" ON public.courier_remittances
 FOR ALL TO authenticated
 USING (private.has_role((select auth.uid()),'admin'::app_role) OR private.has_role((select auth.uid()),'staff'::app_role))
 WITH CHECK (private.has_role((select auth.uid()),'admin'::app_role) OR private.has_role((select auth.uid()),'staff'::app_role));
DROP POLICY IF EXISTS "courier remittance allocations staff read" ON public.courier_remittance_allocations;
CREATE POLICY "courier remittance allocations staff read" ON public.courier_remittance_allocations
 FOR SELECT TO authenticated
 USING (private.has_role((select auth.uid()),'admin'::app_role) OR private.has_role((select auth.uid()),'staff'::app_role));
DROP POLICY IF EXISTS "courier bank receipts staff manage" ON public.courier_bank_receipts;
CREATE POLICY "courier bank receipts staff manage" ON public.courier_bank_receipts
 FOR ALL TO authenticated
 USING (private.has_role((select auth.uid()),'admin'::app_role) OR private.has_role((select auth.uid()),'staff'::app_role))
 WITH CHECK (private.has_role((select auth.uid()),'admin'::app_role) OR private.has_role((select auth.uid()),'staff'::app_role));
DROP POLICY IF EXISTS "courier bank receipt allocations staff read" ON public.courier_bank_receipt_allocations;
CREATE POLICY "courier bank receipt allocations staff read" ON public.courier_bank_receipt_allocations
 FOR SELECT TO authenticated
 USING (private.has_role((select auth.uid()),'admin'::app_role) OR private.has_role((select auth.uid()),'staff'::app_role));
DROP POLICY IF EXISTS "courier financial events staff read" ON public.courier_financial_events;
CREATE POLICY "courier financial events staff read" ON public.courier_financial_events
 FOR SELECT TO authenticated
 USING (private.has_role((select auth.uid()),'admin'::app_role) OR private.has_role((select auth.uid()),'staff'::app_role));

GRANT SELECT, INSERT, UPDATE ON public.courier_remittances TO authenticated;
GRANT SELECT ON public.courier_remittance_allocations TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.courier_bank_receipts TO authenticated;
GRANT SELECT ON public.courier_bank_receipt_allocations TO authenticated;
GRANT SELECT ON public.courier_financial_events TO authenticated;
REVOKE ALL ON public.courier_remittances, public.courier_remittance_allocations,
 public.courier_bank_receipts, public.courier_bank_receipt_allocations,
 public.courier_financial_events FROM anon;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.courier_remittance_allocations FROM authenticated;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.courier_bank_receipt_allocations FROM authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.courier_financial_events FROM authenticated;

CREATE OR REPLACE FUNCTION public.allocate_courier_remittance(
 p_remittance_id uuid, p_shipment_id uuid, p_amount numeric, p_note text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE r public.courier_remittances%ROWTYPE; s public.delivery_shipments%ROWTYPE;
 st public.delivery_cod_settlements%ROWTYPE; used_rem numeric; used_ship numeric; expected numeric; aid uuid;
BEGIN
 IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Allocation amount must be greater than zero'; END IF;
 SELECT * INTO r FROM public.courier_remittances WHERE id=p_remittance_id FOR UPDATE;
 IF NOT FOUND OR r.status <> 'recorded' THEN RAISE EXCEPTION 'Active remittance not found or access denied'; END IF;
 SELECT * INTO s FROM public.delivery_shipments WHERE id=p_shipment_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Shipment not found or access denied'; END IF;
 IF s.courier_id IS DISTINCT FROM r.courier_id THEN RAISE EXCEPTION 'Shipment courier does not match remittance courier'; END IF;
 SELECT * INTO st FROM public.delivery_cod_settlements
 WHERE shipment_id=p_shipment_id AND status IN ('collected','remitted','reconciled')
 ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'No active collected COD settlement exists for shipment'; END IF;
 expected := round(st.amount - st.courier_fee_deducted - st.other_approved_deductions,2);
 IF expected < 0 THEN RAISE EXCEPTION 'Approved deductions exceed collected COD'; END IF;
 SELECT coalesce(sum(amount),0) INTO used_rem FROM public.courier_remittance_allocations
 WHERE remittance_id=p_remittance_id AND status='active';
 SELECT coalesce(sum(amount),0) INTO used_ship FROM public.courier_remittance_allocations
 WHERE shipment_id=p_shipment_id AND status='active';
 IF used_rem + p_amount > r.amount THEN RAISE EXCEPTION 'Allocation exceeds remittance available amount'; END IF;
 IF used_ship + p_amount > expected THEN RAISE EXCEPTION 'Allocation exceeds shipment expected net remittance'; END IF;
 INSERT INTO public.courier_remittance_allocations(remittance_id,shipment_id,amount,note)
 VALUES(p_remittance_id,p_shipment_id,p_amount,nullif(btrim(p_note),'')) RETURNING id INTO aid;
 INSERT INTO public.courier_financial_events(entity_type,entity_id,action,details)
 VALUES('remittance_allocation',aid,'allocated',jsonb_build_object('remittance_id',p_remittance_id,'shipment_id',p_shipment_id,'amount',p_amount));
 RETURN aid;
END $$;

CREATE OR REPLACE FUNCTION public.verify_courier_bank_receipt(p_receipt_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE v public.courier_bank_receipts%ROWTYPE;
BEGIN
 IF NOT (private.has_role((select auth.uid()),'admin'::app_role) OR private.has_role((select auth.uid()),'staff'::app_role)) THEN
   RAISE EXCEPTION 'Staff permission required';
 END IF;
 SELECT * INTO v FROM public.courier_bank_receipts WHERE id=p_receipt_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Bank receipt not found or access denied'; END IF;
 IF v.status <> 'unverified' THEN RAISE EXCEPTION 'Only unverified bank receipts can be verified'; END IF;
 UPDATE public.courier_bank_receipts SET status='verified',verified_by=auth.uid(),verified_at=now() WHERE id=p_receipt_id;
 INSERT INTO public.courier_financial_events(entity_type,entity_id,action,details)
 VALUES('bank_receipt',p_receipt_id,'verified',jsonb_build_object('amount',v.amount,'transaction_reference',v.transaction_reference));
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.allocate_courier_bank_receipt(
 p_bank_receipt_id uuid, p_remittance_id uuid, p_amount numeric, p_note text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE b public.courier_bank_receipts%ROWTYPE; r public.courier_remittances%ROWTYPE;
 used_bank numeric; used_rem numeric; aid uuid;
BEGIN
 IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Bank allocation must be greater than zero'; END IF;
 SELECT * INTO b FROM public.courier_bank_receipts WHERE id=p_bank_receipt_id FOR UPDATE;
 IF NOT FOUND OR b.status <> 'verified' THEN RAISE EXCEPTION 'Verified bank receipt not found or access denied'; END IF;
 SELECT * INTO r FROM public.courier_remittances WHERE id=p_remittance_id FOR UPDATE;
 IF NOT FOUND OR r.status <> 'recorded' THEN RAISE EXCEPTION 'Active remittance not found or access denied'; END IF;
 IF b.currency_code <> r.currency_code THEN RAISE EXCEPTION 'Currency mismatch between bank receipt and remittance'; END IF;
 SELECT coalesce(sum(amount),0) INTO used_bank FROM public.courier_bank_receipt_allocations
 WHERE bank_receipt_id=p_bank_receipt_id AND status='active';
 SELECT coalesce(sum(amount),0) INTO used_rem FROM public.courier_bank_receipt_allocations
 WHERE remittance_id=p_remittance_id AND status='active';
 IF used_bank + p_amount > b.amount THEN RAISE EXCEPTION 'Allocation exceeds bank receipt available amount'; END IF;
 IF used_rem + p_amount > r.amount THEN RAISE EXCEPTION 'Allocation exceeds remittance outstanding amount'; END IF;
 INSERT INTO public.courier_bank_receipt_allocations(bank_receipt_id,remittance_id,amount,note)
 VALUES(p_bank_receipt_id,p_remittance_id,p_amount,nullif(btrim(p_note),'')) RETURNING id INTO aid;
 INSERT INTO public.courier_financial_events(entity_type,entity_id,action,details)
 VALUES('bank_receipt_allocation',aid,'allocated',jsonb_build_object('bank_receipt_id',p_bank_receipt_id,'remittance_id',p_remittance_id,'amount',p_amount));
 RETURN aid;
END $$;

CREATE OR REPLACE FUNCTION public.reverse_courier_remittance_allocation(
 p_allocation_id uuid,p_reason text
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE v public.courier_remittance_allocations%ROWTYPE;
BEGIN
 IF nullif(btrim(p_reason),'') IS NULL THEN RAISE EXCEPTION 'Reversal reason is required'; END IF;
 SELECT * INTO v FROM public.courier_remittance_allocations WHERE id=p_allocation_id FOR UPDATE;
 IF NOT FOUND OR v.status <> 'active' THEN RAISE EXCEPTION 'Active allocation not found or access denied'; END IF;
 UPDATE public.courier_remittance_allocations SET status='reversed',reversed_at=now(),reversed_by=auth.uid(),reversal_reason=btrim(p_reason) WHERE id=p_allocation_id;
 INSERT INTO public.courier_financial_events(entity_type,entity_id,action,reason,details)
 VALUES('remittance_allocation',p_allocation_id,'reversed',btrim(p_reason),jsonb_build_object('amount',v.amount,'shipment_id',v.shipment_id,'remittance_id',v.remittance_id));
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.reverse_courier_bank_receipt_allocation(
 p_allocation_id uuid,p_reason text
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE v public.courier_bank_receipt_allocations%ROWTYPE;
BEGIN
 IF nullif(btrim(p_reason),'') IS NULL THEN RAISE EXCEPTION 'Reversal reason is required'; END IF;
 SELECT * INTO v FROM public.courier_bank_receipt_allocations WHERE id=p_allocation_id FOR UPDATE;
 IF NOT FOUND OR v.status <> 'active' THEN RAISE EXCEPTION 'Active bank allocation not found or access denied'; END IF;
 UPDATE public.courier_bank_receipt_allocations SET status='reversed',reversed_at=now(),reversed_by=auth.uid(),reversal_reason=btrim(p_reason) WHERE id=p_allocation_id;
 INSERT INTO public.courier_financial_events(entity_type,entity_id,action,reason,details)
 VALUES('bank_receipt_allocation',p_allocation_id,'reversed',btrim(p_reason),jsonb_build_object('amount',v.amount,'bank_receipt_id',v.bank_receipt_id,'remittance_id',v.remittance_id));
 RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.allocate_courier_remittance(uuid,uuid,numeric,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.verify_courier_bank_receipt(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.allocate_courier_bank_receipt(uuid,uuid,numeric,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reverse_courier_remittance_allocation(uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reverse_courier_bank_receipt_allocation(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.allocate_courier_remittance(uuid,uuid,numeric,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_courier_bank_receipt(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.allocate_courier_bank_receipt(uuid,uuid,numeric,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reverse_courier_remittance_allocation(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reverse_courier_bank_receipt_allocation(uuid,text) TO authenticated;

CREATE OR REPLACE VIEW public.courier_remittance_reconciliation
WITH (security_invoker=true) AS
SELECT r.id AS remittance_id,r.courier_id,r.remittance_reference,r.transfer_reference,
 r.transfer_date,r.amount,r.currency_code,r.status,
 coalesce(a.allocated_amount,0)::numeric(14,2) AS allocated_to_shipments,
 coalesce(b.bank_received,0)::numeric(14,2) AS verified_bank_received,
 greatest(r.amount-coalesce(b.bank_received,0),0)::numeric(14,2) AS bank_outstanding,
 CASE WHEN r.status='void' THEN 'void'
      WHEN coalesce(a.allocated_amount,0)=0 THEN 'unmatched'
      WHEN coalesce(a.allocated_amount,0)<r.amount THEN 'partially_allocated'
      ELSE 'allocated' END AS allocation_status,
 CASE WHEN r.status='void' THEN 'void'
      WHEN coalesce(b.bank_received,0)=0 THEN 'awaiting_bank_confirmation'
      WHEN coalesce(b.bank_received,0)<r.amount THEN 'partial_bank_received'
      WHEN coalesce(b.bank_received,0)=r.amount THEN 'bank_received'
      ELSE 'overpayment_review' END AS bank_status
FROM public.courier_remittances r
LEFT JOIN LATERAL (
 SELECT sum(x.amount) AS allocated_amount FROM public.courier_remittance_allocations x
 WHERE x.remittance_id=r.id AND x.status='active'
) a ON true
LEFT JOIN LATERAL (
 SELECT sum(x.amount) AS bank_received FROM public.courier_bank_receipt_allocations x
 JOIN public.courier_bank_receipts br ON br.id=x.bank_receipt_id AND br.status='verified'
 WHERE x.remittance_id=r.id AND x.status='active'
) b ON true;

GRANT SELECT ON public.courier_remittance_reconciliation TO authenticated;
COMMENT ON TABLE public.courier_remittances IS 'Royal Express and other courier-reported transfers; separate from verified bank receipts.';
COMMENT ON TABLE public.courier_remittance_allocations IS 'Many-to-many allocation of courier remittances to shipment net COD obligations.';
COMMENT ON TABLE public.courier_bank_receipts IS 'Actual bank statement receipts; only verified receipts count as cash received.';
COMMENT ON TABLE public.courier_bank_receipt_allocations IS 'Many-to-many allocation of bank receipts to courier remittances.';
COMMENT ON TABLE public.courier_financial_events IS 'Append-only audit events for courier remittance and bank reconciliation operations.';
NOTIFY pgrst,'reload schema';
