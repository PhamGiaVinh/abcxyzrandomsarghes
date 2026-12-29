-- Only the runner's fresh schema clone can install the two inert job records.
DO $$ BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
 OR to_regnamespace('cron') IS NOT NULL
 OR to_regprocedure('public.assistant_snapshot_telegram_served()') IS NULL
 OR (SELECT count(*) FROM public.clubs)<>2 THEN RAISE EXCEPTION 'fresh local archive required'; END IF;
END $$;
\i tests/assistant/inert-schedule.pg17.sql
INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
VALUES('92000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000002',111,81,now());
\i tests/assistant/cron-arrivals.pg17.sql
