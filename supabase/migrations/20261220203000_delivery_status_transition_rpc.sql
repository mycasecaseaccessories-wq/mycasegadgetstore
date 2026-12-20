-- Enforce the delivery state machine and write timeline events atomically.
CREATE OR REPLACE FUNCTION public.transition_delivery_shipment(
  p_shipment_id uuid,
  p_new_status text,
  p_note text DEFAULT NULL
) RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_old_status text;
  v_allowed boolean := false;
BEGIN
  SELECT status INTO v_old_status
  FROM public.delivery_shipments
  WHERE id = p_shipment_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Shipment not found or access denied'; END IF;

  v_allowed := CASE v_old_status
    WHEN 'pending' THEN p_new_status IN ('preparing','cancelled')
    WHEN 'preparing' THEN p_new_status IN ('ready_for_pickup','cancelled')
    WHEN 'ready_for_pickup' THEN p_new_status IN ('picked_up','cancelled')
    WHEN 'picked_up' THEN p_new_status IN ('in_transit','delivery_failed','returned')
    WHEN 'in_transit' THEN p_new_status IN ('out_for_delivery','delivery_failed','returned')
    WHEN 'out_for_delivery' THEN p_new_status IN ('delivered','delivery_failed','returned')
    WHEN 'delivery_failed' THEN p_new_status IN ('preparing','picked_up','in_transit','out_for_delivery','returned','cancelled')
    WHEN 'delivered' THEN p_new_status = 'returned'
    ELSE false
  END;
  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Invalid delivery status transition: % -> %', v_old_status, p_new_status;
  END IF;

  UPDATE public.delivery_shipments
  SET status = p_new_status,
      updated_at = now(),
      picked_up_at = CASE WHEN p_new_status = 'picked_up' THEN now() ELSE picked_up_at END,
      delivered_at = CASE WHEN p_new_status = 'delivered' THEN now() ELSE delivered_at END,
      delivery_attempts = CASE WHEN p_new_status = 'delivery_failed' THEN delivery_attempts + 1 ELSE delivery_attempts END
  WHERE id = p_shipment_id;
  INSERT INTO public.delivery_status_events(shipment_id,previous_status,new_status,note)
  VALUES(p_shipment_id,v_old_status,p_new_status,nullif(btrim(p_note),''));
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.transition_delivery_shipment(uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transition_delivery_shipment(uuid,text,text) TO authenticated;
