-- Rollback: revoke service_role reader access to keep unpublished information private.
BEGIN;
CREATE OR REPLACE FUNCTION public.assistant_read_faq(p_club uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 -- Older installations without a timezone setting can still read static FAQs.
 WITH settings AS MATERIALIZED (
 SELECT nullif(btrim(to_jsonb(cs)->>'timezone'),'') AS zone
 FROM public.club_settings cs WHERE cs.club_id=p_club
 ), local_zone AS MATERIALIZED (
 SELECT (SELECT z.name FROM pg_catalog.pg_timezone_names z
         JOIN settings s ON s.zone=z.name LIMIT 1) AS zone
 ), latest AS (
 SELECT DISTINCT ON (article_id,locale) * FROM public.assistant_faq_versions
 WHERE club_id=p_club ORDER BY article_id,locale,revision DESC
 )
 SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
 'clubId',club_id,'id',article_id,'locale',locale,'version',revision,
 'topic',topic,'questions',questions,'answer',CASE
   WHEN topic='schedule' AND strpos(answer,'{{club_start}}')>0
   THEN replace(answer,'{{club_start}}',to_char(starts_at AT TIME ZONE zone,'YYYY-MM-DD HH24:MI')||' '||zone)
   ELSE answer END,'visibility','public',
 'approvedAt',floor(extract(epoch FROM approved_at)*1000),
 'validFrom',floor(extract(epoch FROM approved_at)*1000),
 'validUntil',floor(extract(epoch FROM expires_at)*1000),
 'schedule',CASE WHEN topic='schedule' THEN jsonb_build_object('id',tournament_id,'startTime',starts_at,
 'calendar',strpos(answer,'{{club_start}}')>0,
 'dayOffset',(starts_at AT TIME ZONE zone)::date-(statement_timestamp() AT TIME ZONE zone)::date) END
 )) ORDER BY article_id,locale),'[]'::jsonb)
 FROM latest CROSS JOIN local_zone
 WHERE EXISTS (SELECT FROM public.clubs c WHERE c.id=p_club AND c.status='approved')
 AND (topic<>'schedule' OR EXISTS (
   SELECT FROM public.tournaments t WHERE t.id=latest.tournament_id
   AND t.club_id=p_club AND t.deleted_at IS NULL AND t.status::text='scheduled'
   AND t.start_time=latest.starts_at AND t.start_time>statement_timestamp()
 ))
 AND (strpos(answer,'{{club_start}}')=0 OR
   (topic='schedule' AND zone IS NOT NULL AND length(answer)-length(replace(answer,'{{club_start}}',''))=length('{{club_start}}')))
 AND topic<>'withdraw' AND expires_at>statement_timestamp()
$$;
REVOKE ALL ON FUNCTION public.assistant_read_faq(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_read_faq(uuid) TO service_role;

-- Preserve the original relative day until the worker claims the reply.
CREATE OR REPLACE FUNCTION public.assistant_queue_reply(p_club uuid,p_key text,p_chat bigint,p_locale text,p_sources jsonb,p_staff boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS (SELECT FROM jsonb_array_elements(p_sources) s WHERE
   (s - 'dayOffset') IS DISTINCT FROM jsonb_build_object('id',s->>'id','version',s->'version')
   OR (s ? 'dayOffset' AND (jsonb_typeof(s->'dayOffset')<>'number' OR s->>'dayOffset' !~ '^[0-9]{1,7}$'))
   OR s->>'id' IS NULL OR jsonb_typeof(s->'version') IS DISTINCT FROM 'number')
 THEN RAISE EXCEPTION 'invalid source'; END IF;
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff)
 VALUES(p_key,p_club,p_chat,p_locale,p_sources,p_staff) ON CONFLICT DO NOTHING;
 IF NOT FOUND AND NOT EXISTS (SELECT FROM public.assistant_replies
 WHERE event_key=p_key AND club_id=p_club AND chat_id=p_chat)
 THEN RAISE EXCEPTION 'scope conflict' USING ERRCODE='42501'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.assistant_claim_reply(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job public.assistant_replies; answers jsonb; token uuid:=gen_random_uuid();
BEGIN
 SELECT * INTO job FROM public.assistant_replies
 WHERE club_id=p_club AND split_part(event_key,':',1)=p_bot::text AND state='queued'
 ORDER BY queued_at,event_key LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT coalesce(jsonb_agg(a->>'answer' ORDER BY s.ord),'[]'::jsonb) INTO answers
 FROM jsonb_array_elements(job.sources) WITH ORDINALITY AS s(ref,ord)
 JOIN jsonb_array_elements(public.assistant_read_faq(p_club)) a
 ON a->>'locale'=job.locale AND a->'id'=s.ref->'id' AND a->'version'=s.ref->'version'
 AND (CASE WHEN a->'schedule'->>'calendar'='true'
      THEN a->'schedule'->'dayOffset'=s.ref->'dayOffset'
      ELSE NOT (s.ref ? 'dayOffset') END);
 IF NOT EXISTS (SELECT FROM public.clubs WHERE id=p_club AND status='approved')
 OR jsonb_array_length(answers)<>jsonb_array_length(job.sources) THEN
   UPDATE public.assistant_replies SET state='suppressed',finished_at=clock_timestamp()
   WHERE event_key=job.event_key;
   RETURN jsonb_build_object('state','suppressed');
 END IF;
 UPDATE public.assistant_replies SET state='sending',attempt=token,claimed_at=clock_timestamp()
 WHERE event_key=job.event_key;
 RETURN jsonb_build_object('key',job.event_key,'state','sending','attempt',token,
 'chatId',job.chat_id,'locale',job.locale,'answers',answers,'needsStaff',job.needs_staff,
 'clarification',job.clarification);
END $$;

COMMIT;
