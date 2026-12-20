-- Tighten POD eligibility and enforce return/exchange workflow transitions.
CREATE OR REPLACE FUNCTION public.record_delivery_proof(
  p_shipment_id uuid,p_received_by text,p_recipient_relation text DEFAULT NULL,
  p_proof_image_url text DEFAULT NULL,p_signature_image_url text DEFAULT NULL,
  p_latitude numeric DEFAULT NULL,p_longitude numeric DEFAULT NULL,
  p_note text DEFAULT NULL,p_delivered_at timestamptz DEFAULT now()
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER
SET search_path=public,pg_temp
AS $$
DECLARE v_proof_id uuid; v_previous_status text;
BEGIN
 IF nullif(btrim(p_received_by),'') IS NULL THEN RAISE EXCEPTION 'Receiver name is required'; END IF;
 SELECT status INTO v_previous_status FROM public.delivery_shipments WHERE id=p_shipment_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Shipment not found or access denied'; END IF;
 IF v_previous_status NOT IN ('out_for_delivery','delivery_failed') THEN
   RAISE EXCEPTION 'POD can only be recorded for an out-for-delivery or failed-attempt shipment';
 END IF;
 INSERT INTO public.delivery_proofs(shipment_id,received_by,recipient_relation,proof_image_url,signature_image_url,latitude,longitude,note,delivered_at)
 VALUES(p_shipment_id,btrim(p_received_by),nullif(btrim(p_recipient_relation),''),nullif(btrim(p_proof_image_url),''),nullif(btrim(p_signature_image_url),''),p_latitude,p_longitude,nullif(btrim(p_note),''),coalesce(p_delivered_at,now()))
 RETURNING id INTO v_proof_id;
 UPDATE public.delivery_shipments SET status='delivered',delivered_at=coalesce(p_delivered_at,now()),delivery_note=nullif(btrim(p_note),''),updated_at=now() WHERE id=p_shipment_id;
 INSERT INTO public.delivery_status_events(shipment_id,previous_status,new_status,note,location_text)
 VALUES(p_shipment_id,v_previous_status,'delivered','Proof of delivery recorded'||CASE WHEN nullif(btrim(p_note),'') IS NULL THEN '' ELSE ': '||btrim(p_note) END,
 CASE WHEN p_latitude IS NOT NULL AND p_longitude IS NOT NULL THEN p_latitude::text||', '||p_longitude::text ELSE NULL END);
 RETURN v_proof_id;
END; $$;

CREATE OR REPLACE FUNCTION public.transition_delivery_return(
 p_request_id uuid,p_new_status text,p_resolution_note text DEFAULT NULL
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER
SET search_path=public,pg_temp
AS $$
DECLARE v_old_status text; v_allowed boolean:=false;
BEGIN
 SELECT status INTO v_old_status FROM public.delivery_return_requests WHERE id=p_request_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Return request not found or access denied'; END IF;
 v_allowed:=CASE v_old_status
  WHEN 'requested' THEN p_new_status IN ('approved','rejected','cancelled')
  WHEN 'approved' THEN p_new_status IN ('pickup_scheduled','picked_up','received','inspecting','cancelled')
  WHEN 'pickup_scheduled' THEN p_new_status IN ('picked_up','cancelled')
  WHEN 'picked_up' THEN p_new_status IN ('received','cancelled')
  WHEN 'received' THEN p_new_status='inspecting'
  WHEN 'inspecting' THEN p_new_status IN ('exchange_processing','refund_pending','completed','rejected')
  WHEN 'exchange_processing' THEN p_new_status IN ('exchanged','completed')
  WHEN 'exchanged' THEN p_new_status='completed'
  WHEN 'refund_pending' THEN p_new_status IN ('refunded','cancelled')
  WHEN 'refunded' THEN p_new_status='completed'
  ELSE false
 END;
 IF NOT v_allowed THEN RAISE EXCEPTION 'Invalid return/exchange transition: % -> %',v_old_status,p_new_status; END IF;
 UPDATE public.delivery_return_requests
 SET status=p_new_status,
     resolution_note=coalesce(nullif(btrim(p_resolution_note),''),resolution_note),
     reviewed_by=CASE WHEN p_new_status IN ('approved','rejected') THEN auth.uid() ELSE reviewed_by END,
     approved_at=CASE WHEN p_new_status='approved' THEN now() ELSE approved_at END,
     received_at=CASE WHEN p_new_status='received' THEN now() ELSE received_at END,
     completed_at=CASE WHEN p_new_status IN ('completed','exchanged','refunded') THEN now() ELSE completed_at END,
     updated_at=now()
 WHERE id=p_request_id;
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.record_delivery_proof(uuid,text,text,text,text,numeric,numeric,text,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_delivery_proof(uuid,text,text,text,text,numeric,numeric,text,timestamptz) TO authenticated;
REVOKE ALL ON FUNCTION public.transition_delivery_return(uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transition_delivery_return(uuid,text,text) TO authenticated;
