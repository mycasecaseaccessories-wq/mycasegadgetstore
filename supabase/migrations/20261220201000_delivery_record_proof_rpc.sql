-- Transactional proof-of-delivery capture. SECURITY INVOKER keeps RLS in force.
CREATE OR REPLACE FUNCTION public.record_delivery_proof(
  p_shipment_id uuid,
  p_received_by text,
  p_recipient_relation text DEFAULT NULL,
  p_proof_image_url text DEFAULT NULL,
  p_signature_image_url text DEFAULT NULL,
  p_latitude numeric DEFAULT NULL,
  p_longitude numeric DEFAULT NULL,
  p_note text DEFAULT NULL,
  p_delivered_at timestamptz DEFAULT now()
) RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_proof_id uuid;
  v_previous_status text;
BEGIN
  IF nullif(btrim(p_received_by), '') IS NULL THEN
    RAISE EXCEPTION 'Receiver name is required';
  END IF;
  SELECT status INTO v_previous_status
  FROM public.delivery_shipments
  WHERE id = p_shipment_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shipment not found or access denied';
  END IF;
  INSERT INTO public.delivery_proofs(
    shipment_id, received_by, recipient_relation, proof_image_url,
    signature_image_url, latitude, longitude, note, delivered_at
  ) VALUES (
    p_shipment_id, btrim(p_received_by), nullif(btrim(p_recipient_relation), ''),
    nullif(btrim(p_proof_image_url), ''), nullif(btrim(p_signature_image_url), ''),
    p_latitude, p_longitude, nullif(btrim(p_note), ''), coalesce(p_delivered_at, now())
  ) RETURNING id INTO v_proof_id;
  UPDATE public.delivery_shipments
  SET status = 'delivered', delivered_at = coalesce(p_delivered_at, now()),
      delivery_note = nullif(btrim(p_note), ''), updated_at = now()
  WHERE id = p_shipment_id;
  INSERT INTO public.delivery_status_events(
    shipment_id, previous_status, new_status, note, location_text
  ) VALUES (
    p_shipment_id, v_previous_status, 'delivered',
    'Proof of delivery recorded' || CASE WHEN nullif(btrim(p_note), '') IS NULL THEN '' ELSE ': ' || btrim(p_note) END,
    CASE WHEN p_latitude IS NOT NULL AND p_longitude IS NOT NULL
      THEN p_latitude::text || ', ' || p_longitude::text ELSE NULL END
  );
  RETURN v_proof_id;
END;
$$;
REVOKE ALL ON FUNCTION public.record_delivery_proof(uuid,text,text,text,text,numeric,numeric,text,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_delivery_proof(uuid,text,text,text,text,numeric,numeric,text,timestamptz) TO authenticated;
