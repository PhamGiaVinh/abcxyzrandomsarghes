-- Rollback: revoke the service grant and disable keep prompts. The write RPC
-- independently locks and checks the live state on every confirmation.
BEGIN;
CREATE FUNCTION public.assistant_keep_preview(p_club uuid,p_bot bigint,p_chat bigint,p_journey uuid,p_sent bigint)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE
 WHEN EXISTS(SELECT FROM public.assistant_service_cancellations x WHERE x.journey=j.id AND x.state<>'DECLINED') THEN 'unavailable'
 WHEN EXISTS(SELECT FROM public.assistant_journey_keeps k WHERE k.journey=j.id) THEN 'recorded'
 ELSE 'available' END
 FROM public.assistant_journeys j JOIN public.assistant_links l ON l.id=j.binding
 JOIN public.clubs c ON c.id=l.club_id LEFT JOIN public.assistant_bundles b ON b.journey=j.id
 WHERE j.id=p_journey AND c.id=p_club AND c.status='approved' AND l.bot=p_bot AND l.chat=p_chat
 AND p_sent BETWEEN extract(epoch FROM statement_timestamp())-300 AND extract(epoch FROM statement_timestamp())+5
 AND l.revoked_at IS NULL AND extract(epoch FROM l.confirmed_at)<=p_sent
 AND (CASE WHEN b.journey IS NULL THEN j.result ELSE b.result END)->>'status'='PARTIALLY_CONFIRMED'
$$;
REVOKE ALL ON FUNCTION public.assistant_keep_preview(uuid,bigint,bigint,uuid,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.assistant_keep_preview(uuid,bigint,bigint,uuid,bigint) TO service_role;
COMMIT;
