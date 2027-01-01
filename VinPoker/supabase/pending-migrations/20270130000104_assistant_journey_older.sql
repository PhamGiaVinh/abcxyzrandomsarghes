-- Keep the first-page RPC and its five-item limit for previous Edge versions.
-- The continuation is the last journey shown. Resolve its sort key in the current link.
BEGIN;
ALTER FUNCTION public.assistant_journey_recent(uuid,bigint,bigint,bigint) RENAME TO assistant_journey_recent_before_pages;
REVOKE ALL ON FUNCTION public.assistant_journey_recent_before_pages(uuid,bigint,bigint,bigint)
 FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_journey_older(p_club uuid,p_bot bigint,p_chat bigint,p_sent bigint,p_journey uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT (
   WITH candidates AS (
     SELECT q.id,q.expires_at,q.quote,b.journey IS NOT NULL AS bundle
     FROM public.assistant_journeys q LEFT JOIN public.assistant_bundles b ON b.journey=q.id
     WHERE q.binding=l.id AND (q.result IS NOT NULL OR b.result IS NOT NULL
       OR least(q.expires_at,b.expires_at)>statement_timestamp())
       AND (p_journey IS NULL OR q.expires_at<anchor.expires_at
         OR (q.expires_at=anchor.expires_at AND q.id>anchor.id))
     ORDER BY q.expires_at DESC,q.id LIMIT 6
   ), ranked AS (
     SELECT *,row_number() OVER (ORDER BY expires_at DESC,id) AS pos,count(*) OVER () AS available
     FROM candidates
   )
   SELECT coalesce(jsonb_agg(jsonb_build_object(
     'id',j.id,'bundle',j.bundle,'start',(SELECT min((s->>'start')::numeric)
       FROM jsonb_array_elements(j.quote->'orders') o
       CROSS JOIN LATERAL jsonb_array_elements(o->'slots') s))
     || CASE WHEN j.pos=5 AND j.available=6 THEN '{"more":true}'::jsonb ELSE '{}'::jsonb END
     ORDER BY j.pos),'[]'::jsonb)
   FROM ranked j WHERE j.pos<=5
 )
 FROM public.assistant_links l JOIN public.clubs c ON c.id=l.club_id
 LEFT JOIN public.assistant_journeys anchor ON anchor.id=p_journey AND anchor.binding=l.id
 WHERE c.id=p_club AND c.status='approved' AND l.bot=p_bot AND l.chat=p_chat
   AND p_sent BETWEEN extract(epoch FROM statement_timestamp())-120 AND extract(epoch FROM statement_timestamp())+5
   AND l.confirmed_at<=to_timestamp(p_sent) AND l.revoked_at IS NULL
   AND (p_journey IS NULL OR anchor.id IS NOT NULL)
$$;
CREATE FUNCTION public.assistant_journey_recent(p_club uuid,p_bot bigint,p_chat bigint,p_sent bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT public.assistant_journey_older(p_club,p_bot,p_chat,p_sent,NULL)
$$;
REVOKE ALL ON FUNCTION public.assistant_journey_recent(uuid,bigint,bigint,bigint),
 public.assistant_journey_older(uuid,bigint,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_journey_recent(uuid,bigint,bigint,bigint),
 public.assistant_journey_older(uuid,bigint,bigint,bigint,uuid) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
