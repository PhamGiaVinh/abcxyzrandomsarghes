-- Remove only the inert rows from the runner-owned catalog.
DO $$
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
 OR (SELECT count(*) FROM public.assistant_owner_deliveries WHERE state='accepted' AND includes_digest_v2 IS TRUE)<>1
 THEN RAISE EXCEPTION 'isolated accepted delivery required'; END IF;
 DELETE FROM cron.job WHERE jobname IN ('assistant-owner-support-daily','assistant-arrival-draft-expiry');
 IF EXISTS(SELECT FROM cron.job) OR (SELECT count(*) FROM public.assistant_arrivals WHERE confirmed_at IS NOT NULL)<>1
 THEN RAISE EXCEPTION 'schedule stop mismatch'; END IF;
END $$;
SELECT 'PASS inert schedule removal and one accepted owner delivery';
