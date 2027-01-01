-- Private receipt recovery only. A missing receipt is not consent to register.
BEGIN;
CREATE FUNCTION public.assistant_quote_ticket(p_club uuid,p_bot bigint,p_chat bigint,p_quote uuid,p_reentry boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.assistant_registration_quotes; actor_id uuid; ref text; ticket jsonb;
BEGIN
 -- Wait for an in-flight confirmation before observing its receipt.
 SELECT item.* INTO q FROM public.assistant_registration_quotes item
 JOIN public.assistant_links l ON l.id=item.binding
 JOIN public.clubs c ON c.id=l.club_id
 WHERE item.id=p_quote AND c.id=p_club AND c.status='approved'
 AND l.bot=p_bot AND l.chat=p_chat AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL
 AND ((p_reentry AND item.terms#>>'{price,reentry}'='true')
   OR (NOT p_reentry AND item.terms#>>'{price,reentry}' IS NULL))
 FOR SHARE OF item,l,c;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF q.registration_id IS NULL THEN RETURN jsonb_build_object('state','unrecorded'); END IF;
 actor_id:=public.assistant_link_actor(p_club,p_bot,p_chat,q.binding);
 SELECT r.reference_code INTO ref FROM public.tournament_registrations r
 WHERE r.id=q.registration_id AND r.club_id=p_club AND r.tournament_id=q.tournament_id
 AND r.player_id=actor_id AND (r.source_entry_id IS NOT NULL)=p_reentry
 AND r.source_entry_id::text IS NOT DISTINCT FROM q.terms#>>'{price,source_entry_id}';
 IF NOT FOUND OR ref IS NULL THEN RETURN NULL; END IF;
 ticket:=public.assistant_registration_status(p_club,actor_id,q.registration_id);
 IF ticket->'reentry' IS DISTINCT FROM to_jsonb(p_reentry) THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('reference',ref,'ticket',ticket);
END $$;
REVOKE ALL ON FUNCTION public.assistant_quote_ticket(uuid,bigint,bigint,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_quote_ticket(uuid,bigint,bigint,uuid,boolean) TO service_role;
COMMIT;
