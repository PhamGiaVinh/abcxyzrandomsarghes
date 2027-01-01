-- Rollback: revoke menu access. The private destination must be rechecked at order time.
BEGIN;
CREATE FUNCTION public.assistant_fnb_destination(p_club uuid,p_binding uuid,p_registration uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE target jsonb; player uuid; proof jsonb;
BEGIN
 SELECT l.actor INTO player FROM public.assistant_links l JOIN public.clubs c ON c.id=l.club_id
 WHERE l.id=p_binding AND l.club_id=p_club AND l.revoked_at IS NULL AND l.confirmed_at IS NOT NULL
 AND c.status='approved' FOR SHARE OF l,c;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT jsonb_build_object('entry',e.id,'seat',s.id,'session',ts.id,'table',t.game_table_id,
 'tableNumber',t.table_number,'seatNumber',s.seat_number,'tokenId',q.id)
 INTO target FROM public.tournament_registrations r
 JOIN public.tournaments tour ON tour.id=r.tournament_id AND tour.club_id=r.club_id
 JOIN public.tournament_entries e ON e.registration_id=r.id AND e.tournament_id=tour.id AND e.player_id=player
 JOIN public.tournament_seats s ON s.id=e.seat_id AND s.entry_id=e.id AND s.player_id=player AND s.tournament_id=tour.id
 JOIN public.tournament_tables t ON t.id=s.tournament_table_id AND t.tournament_id=tour.id
 JOIN public.table_sessions ts ON ts.id=s.table_session_id AND ts.id=t.table_session_id AND ts.closed_at IS NULL
 AND ts.game_table_id=t.game_table_id AND ts.club_id=p_club AND ts.tournament_id=tour.id
 JOIN public.fnb_table_qr_tokens q ON q.club_id=p_club AND q.table_ref=t.game_table_id AND q.is_active AND q.revoked_at IS NULL
 JOIN public.fnb_settings f ON f.club_id=p_club AND f.guest_order_enabled
 WHERE r.id=p_registration AND r.club_id=p_club AND r.player_id=player AND e.status='seated'
 AND s.is_active AND s.status='active' AND t.status='active'
 FOR SHARE OF r,tour,e,s,t,ts,q,f;
 IF NOT FOUND THEN RETURN NULL; END IF;
 proof:=public.assistant_registration_status(p_club,player,p_registration);
 IF (proof @> jsonb_build_object('seat','current','tableNumber',target->'tableNumber','seatNumber',target->'seatNumber')) IS NOT TRUE
 THEN RETURN NULL; END IF;
 RETURN target;
END $$;
REVOKE ALL ON FUNCTION public.assistant_fnb_destination(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_fnb_menu(p_club uuid,p_bot bigint,p_chat bigint,p_reference text,p_sent bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE binding uuid; rid uuid; dest jsonb; menu jsonb; items jsonb;
BEGIN
 IF p_sent IS NULL OR p_sent NOT BETWEEN extract(epoch FROM statement_timestamp())-120 AND extract(epoch FROM statement_timestamp())+5
 OR p_reference IS NULL OR p_reference !~ '^(VINREG|REENTRY-)[A-Z0-9]{8}$' THEN RETURN NULL; END IF;
 SELECT l.id,r.id INTO binding,rid FROM public.assistant_links l JOIN public.tournament_registrations r
 ON r.club_id=l.club_id AND r.player_id=l.actor
 WHERE l.club_id=p_club AND l.bot=p_bot AND l.chat=p_chat AND l.confirmed_at<=to_timestamp(p_sent)
 AND l.revoked_at IS NULL AND upper(r.reference_code)=p_reference;
 IF NOT FOUND THEN RETURN NULL; END IF;
 dest:=public.assistant_fnb_destination(p_club,binding,rid);
 IF dest IS NULL THEN RETURN NULL; END IF;
 SELECT public.fnb_guest_lookup(q.token) INTO menu FROM public.fnb_table_qr_tokens q WHERE q.id=(dest->>'tokenId')::uuid;
 IF menu->>'status' IS DISTINCT FROM 'ok' OR jsonb_typeof(menu->'items') IS DISTINCT FROM 'array' THEN RETURN NULL; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',m->'id','name',m->'name','price',m->'price_vnd') ORDER BY pos),'[]')
 INTO items FROM jsonb_array_elements(menu->'items') WITH ORDINALITY a(m,pos);
 RETURN jsonb_build_object('tableNumber',dest->'tableNumber','seatNumber',dest->'seatNumber','items',items);
END $$;
REVOKE ALL ON FUNCTION public.assistant_fnb_menu(uuid,bigint,bigint,text,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_fnb_menu(uuid,bigint,bigint,text,bigint) TO service_role;
COMMIT;
