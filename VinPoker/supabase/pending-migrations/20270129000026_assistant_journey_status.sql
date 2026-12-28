-- Read only. Rollback by revoking EXECUTE from service_role.
BEGIN;
CREATE FUNCTION public.assistant_journey_status(p_club uuid,p_bot bigint,p_chat bigint,p_journey uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN j.result IS NOT NULL THEN j.result
   WHEN j.expires_at<=statement_timestamp() THEN jsonb_build_object('id',j.id,'status','EXPIRED')
   ELSE j.quote||jsonb_build_object('id',j.id,'expires',j.expires_at) END
 FROM public.assistant_journeys j
 JOIN public.assistant_links l ON l.id=j.binding
 JOIN public.clubs c ON c.id=l.club_id
 WHERE j.id=p_journey AND c.id=p_club AND c.status='approved'
 AND l.bot=p_bot AND l.chat=p_chat AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL
$$;
REVOKE ALL ON FUNCTION public.assistant_journey_status(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.assistant_journey_status(uuid,bigint,bigint,uuid) TO service_role;
COMMIT;
