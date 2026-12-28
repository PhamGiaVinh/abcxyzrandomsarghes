-- Retain owner approval, exact start and tenant checks for pre-start Ops states.
CREATE OR REPLACE FUNCTION public.assistant_publish_faq(
 p_club uuid,p_article text,p_locale text,p_expected integer,p_topic text,
 p_questions text[],p_answer text,p_expires timestamptz,
 p_tournament uuid DEFAULT NULL,p_start timestamptz DEFAULT NULL
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); current_revision integer;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=actor FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'owner required' USING ERRCODE='42501'; END IF;
 SELECT coalesce(max(revision),0) INTO current_revision FROM public.assistant_faq_versions
 WHERE club_id=p_club AND article_id=p_article AND locale=p_locale;
 IF p_expected IS DISTINCT FROM current_revision THEN
   RAISE EXCEPTION 'refresh FAQ revision' USING ERRCODE='40001';
 END IF;
 IF p_topic='schedule' AND NOT EXISTS (
   SELECT FROM public.tournaments WHERE club_id=p_club AND id=p_tournament
   AND start_time=p_start AND start_time>statement_timestamp()
   AND status::text IN ('scheduled','upcoming','registering') AND deleted_at IS NULL
 ) THEN RAISE EXCEPTION 'schedule unavailable'; END IF;
 IF EXISTS (SELECT FROM unnest(p_questions) q WHERE length(btrim(q)) NOT BETWEEN 1 AND 512)
 THEN RAISE EXCEPTION 'invalid question'; END IF;
 INSERT INTO public.assistant_faq_versions
 (club_id,article_id,locale,revision,approved_by,topic,questions,answer,expires_at,tournament_id,starts_at)
 VALUES(p_club,p_article,p_locale,current_revision+1,actor,p_topic,p_questions,p_answer,p_expires,p_tournament,p_start);
 RETURN current_revision+1;
END $$;
REVOKE ALL ON FUNCTION public.assistant_publish_faq(uuid,text,text,integer,text,text[],text,timestamptz,uuid,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_publish_faq(uuid,text,text,integer,text,text[],text,timestamptz,uuid,timestamptz) TO authenticated;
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
   AND t.club_id=p_club AND t.deleted_at IS NULL AND t.status::text IN ('scheduled','upcoming','registering')
   AND t.start_time=latest.starts_at AND t.start_time>statement_timestamp()
 ))
 AND (strpos(answer,'{{club_start}}')=0 OR
   (topic='schedule' AND zone IS NOT NULL AND length(answer)-length(replace(answer,'{{club_start}}',''))=length('{{club_start}}')))
 AND topic<>'withdraw' AND expires_at>statement_timestamp()
$$;
REVOKE ALL ON FUNCTION public.assistant_read_faq(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_read_faq(uuid) TO service_role;
