-- Rollback: revoke service_role reader access to keep unpublished information private.
BEGIN;
CREATE OR REPLACE FUNCTION public.assistant_read_faq(p_club uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH latest AS (
 SELECT DISTINCT ON (article_id,locale) * FROM public.assistant_faq_versions
 WHERE club_id=p_club ORDER BY article_id,locale,revision DESC
 )
 SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
 'clubId',club_id,'id',article_id,'locale',locale,'version',revision,
 'topic',topic,'questions',questions,'answer',answer,'visibility','public',
 'approvedAt',floor(extract(epoch FROM approved_at)*1000),
 'validFrom',floor(extract(epoch FROM approved_at)*1000),
 'validUntil',floor(extract(epoch FROM expires_at)*1000),
 'schedule',CASE WHEN topic='schedule' THEN jsonb_build_object('id',tournament_id,'startTime',starts_at) END
 )) ORDER BY article_id,locale),'[]'::jsonb)
 FROM latest
 WHERE EXISTS (SELECT FROM public.clubs c WHERE c.id=p_club AND c.status='approved')
 AND (topic<>'schedule' OR EXISTS (
   SELECT FROM public.tournaments t WHERE t.id=latest.tournament_id
   AND t.club_id=p_club AND t.deleted_at IS NULL AND t.status::text='scheduled'
   AND t.start_time=latest.starts_at AND t.start_time>statement_timestamp()
 ))
 AND topic<>'withdraw' AND expires_at>statement_timestamp()
$$;
REVOKE ALL ON FUNCTION public.assistant_read_faq(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_read_faq(uuid) TO service_role;
COMMIT;
