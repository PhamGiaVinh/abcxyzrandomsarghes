-- Only the current link can recover commands. Quote expiry follows creation by five minutes.
BEGIN;
CREATE FUNCTION public.assistant_journey_recent(p_club uuid,p_bot bigint,p_chat bigint,p_sent bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT (SELECT coalesce(jsonb_agg(jsonb_build_object(
   'id',j.id,'bundle',j.bundle,'start',(SELECT min((s->>'start')::numeric)
     FROM jsonb_array_elements(j.quote->'orders') o
     CROSS JOIN LATERAL jsonb_array_elements(o->'slots') s))
   ORDER BY j.expires_at DESC,j.id),'[]'::jsonb)
 FROM (SELECT q.id,q.expires_at,q.quote,b.journey IS NOT NULL AS bundle
   FROM public.assistant_journeys q LEFT JOIN public.assistant_bundles b ON b.journey=q.id
   WHERE q.binding=l.id AND (q.result IS NOT NULL OR b.result IS NOT NULL
     OR least(q.expires_at,b.expires_at)>statement_timestamp())
   ORDER BY q.expires_at DESC,q.id LIMIT 5) j)
 FROM public.assistant_links l JOIN public.clubs c ON c.id=l.club_id
 WHERE c.id=p_club AND c.status='approved' AND l.bot=p_bot AND l.chat=p_chat
 AND p_sent BETWEEN extract(epoch FROM statement_timestamp())-120 AND extract(epoch FROM statement_timestamp())+5
 AND l.confirmed_at<=to_timestamp(p_sent) AND l.revoked_at IS NULL
$$;
REVOKE ALL ON FUNCTION public.assistant_journey_recent(uuid,bigint,bigint,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.assistant_journey_recent(uuid,bigint,bigint,bigint) TO service_role;
COMMIT;
