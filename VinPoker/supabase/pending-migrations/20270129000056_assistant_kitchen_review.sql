-- Rollback: revoke the batch read. Manual checks and kitchen mutations are independent.
BEGIN;
CREATE FUNCTION public.assistant_kitchen_review(p_club uuid,p_orders uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); oid uuid; receipt jsonb; states jsonb:='{}';
BEGIN
 IF actor IS NULL OR (public.is_club_fnb(actor,p_club) OR public.is_club_owner(actor,p_club)) IS NOT TRUE
 OR NOT EXISTS(SELECT FROM public.clubs WHERE id=p_club AND status='approved') THEN RAISE insufficient_privilege; END IF;
 IF p_orders IS NULL OR cardinality(p_orders) NOT BETWEEN 1 AND 100 THEN RAISE invalid_parameter_value; END IF;
 -- Same FIFO board cap. No coordinates, payment amounts or customer identity in the response.
 FOR oid IN SELECT id FROM public.fnb_orders WHERE club_id=p_club AND id=ANY(p_orders)
 AND status='paid' AND client_request_id LIKE 'assistant:%' ORDER BY id LOOP
   receipt:=public.assistant_food_receipt(p_club,oid);
   IF receipt->>'status'='paid' AND receipt->>'destination' IN ('review','current') THEN
     states:=states||jsonb_build_object(oid::text,receipt->>'destination');
   END IF;
 END LOOP;
 RETURN states;
END $$;
REVOKE ALL ON FUNCTION public.assistant_kitchen_review(uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_kitchen_review(uuid,uuid[]) TO authenticated;
COMMIT;
