-- Rollback: revoke the list reader. No reservation or price is made here.
BEGIN;
CREATE FUNCTION public.assistant_register_options(p_club uuid,p_bot bigint,p_chat bigint,p_sent bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE player uuid;
BEGIN
 IF p_sent IS NULL OR p_sent NOT BETWEEN extract(epoch FROM statement_timestamp())-120
 AND extract(epoch FROM statement_timestamp())+5 THEN RETURN NULL; END IF;
 SELECT l.actor INTO player FROM public.assistant_links l JOIN public.clubs c ON c.id=l.club_id
 WHERE l.club_id=p_club AND c.status='approved' AND l.bot=p_bot AND l.chat=p_chat
 AND l.confirmed_at<=to_timestamp(p_sent) AND l.revoked_at IS NULL FOR SHARE OF l,c;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,
 'start',extract(epoch FROM start_time)) ORDER BY start_time,id),'[]'::jsonb)
 FROM (SELECT t.id,t.name,t.start_time FROM public.tournaments t
 WHERE t.club_id=p_club AND t.deleted_at IS NULL AND t.status::text IN ('scheduled','registering','active')
 AND t.start_time>=statement_timestamp()-interval '1 hour' AND length(btrim(t.name)) BETWEEN 1 AND 200
 AND public.assistant_initial_terms(p_club,player,t.id) IS NOT NULL
 ORDER BY t.start_time,t.id LIMIT 8) eligible);
END $$;
REVOKE ALL ON FUNCTION public.assistant_register_options(uuid,bigint,bigint,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_register_options(uuid,bigint,bigint,bigint) TO service_role;
COMMIT;
