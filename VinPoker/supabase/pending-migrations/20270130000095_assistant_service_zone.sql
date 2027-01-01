-- Display only. Never shift inventory instants or use the timezone as a quote term.
BEGIN;
CREATE FUNCTION public.assistant_service_zone(p_club uuid,p_bot bigint,p_chat bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT to_jsonb(nullif(btrim(to_jsonb(s)->>'timezone'),''))
 FROM public.club_settings s JOIN public.clubs c ON c.id=s.club_id
 WHERE s.club_id=p_club AND c.status='approved' AND EXISTS (
   SELECT FROM public.assistant_links l WHERE l.club_id=s.club_id
   AND l.bot=p_bot AND l.chat=p_chat AND l.revoked_at IS NULL
   AND l.confirmed_at<=statement_timestamp())
$$;
REVOKE ALL ON FUNCTION public.assistant_service_zone(uuid,bigint,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.assistant_service_zone(uuid,bigint,bigint) TO service_role;
COMMIT;
