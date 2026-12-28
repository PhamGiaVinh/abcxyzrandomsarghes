-- Rollback: revoke both reader grants. No changes to payment or shipping.
BEGIN;
CREATE FUNCTION public.assistant_food_receipt(p_club uuid,p_order uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE food public.fnb_orders; quote public.assistant_fnb_quotes; location jsonb; result jsonb;
BEGIN
 SELECT * INTO food FROM public.fnb_orders WHERE id=p_order AND club_id=p_club FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT q.* INTO quote FROM public.assistant_fnb_quotes q JOIN public.assistant_links l ON l.id=q.binding
 WHERE l.club_id=p_club AND q.order_id=food.id AND q.confirmed_at IS NOT NULL
 AND food.client_request_id='assistant:'||q.id::text;
 IF NOT FOUND THEN RETURN NULL; END IF;
 result:=jsonb_build_object('order',food.id,'status',food.status,'total',food.subtotal_vnd);
 IF food.status NOT IN ('pending','paid') THEN RETURN result; END IF;
 location:=public.assistant_fnb_destination(p_club,quote.binding,quote.registration_id);
 IF location IS DISTINCT FROM quote.destination
 OR food.table_ref IS DISTINCT FROM (location->>'table')::uuid
 OR food.guest_seat IS DISTINCT FROM (location->>'seatNumber')::smallint
 OR food.qr_token_id IS DISTINCT FROM (location->>'tokenId')::uuid THEN
 RETURN result||jsonb_build_object('destination','review');
 END IF;
 RETURN result||jsonb_build_object('destination','current','tableNumber',location->'tableNumber','seatNumber',location->'seatNumber');
END $$;
REVOKE ALL ON FUNCTION public.assistant_food_receipt(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_fnb_service_location(p_club uuid,p_order uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); result jsonb;
BEGIN
 IF actor IS NULL OR (public.is_club_fnb(actor,p_club) OR public.is_club_owner(actor,p_club)) IS NOT TRUE
 THEN RAISE insufficient_privilege; END IF;
 result:=public.assistant_food_receipt(p_club,p_order);
 RETURN result-'total';
END $$;
REVOKE ALL ON FUNCTION public.assistant_fnb_service_location(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_fnb_service_location(uuid,uuid) TO authenticated;

CREATE FUNCTION public.assistant_fnb_status(p_club uuid,p_bot bigint,p_chat bigint,p_quote uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.assistant_fnb_quotes;
BEGIN
 SELECT f.* INTO q FROM public.assistant_fnb_quotes f JOIN public.assistant_links l ON l.id=f.binding
 JOIN public.clubs c ON c.id=l.club_id WHERE f.id=p_quote AND c.id=p_club AND c.status='approved'
 AND l.bot=p_bot AND l.chat=p_chat AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL
 FOR SHARE OF l,c,f;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF q.order_id IS NULL THEN RETURN jsonb_build_object('status',CASE WHEN q.expires_at<=clock_timestamp()
 THEN 'quote_expired' ELSE 'quoted' END); END IF;
 RETURN public.assistant_food_receipt(p_club,q.order_id);
END $$;
REVOKE ALL ON FUNCTION public.assistant_fnb_status(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_fnb_status(uuid,bigint,bigint,uuid) TO service_role;
COMMIT;
