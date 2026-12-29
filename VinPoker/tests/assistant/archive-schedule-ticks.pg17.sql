-- No native scheduler. Exercise the exact registered statements three times.
DO $$
DECLARE job record;
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
 OR (SELECT count(*) FROM cron.job)<>2 OR (SELECT count(*) FROM public.assistant_arrivals)<>2
 OR EXISTS(SELECT FROM public.assistant_owner_support_days)
 THEN RAISE EXCEPTION 'fresh local schedule fixture required'; END IF;
  FOR job IN SELECT * FROM cron.job ORDER BY jobid LOOP
   IF job.username IS DISTINCT FROM current_user OR job.active IS NOT TRUE
   OR job.database IS DISTINCT FROM current_database() OR job.schedule IS DISTINCT FROM '*/5 * * * *'
   OR job.command IS NULL OR job.command IS DISTINCT FROM
    (CASE job.jobname
     WHEN 'assistant-owner-support-daily' THEN 'SET lock_timeout=''1s''; SET statement_timeout=''10s''; SELECT public.assistant_run_daily();'
     WHEN 'assistant-arrival-draft-expiry' THEN 'SET lock_timeout=''1s''; SET statement_timeout=''10s''; SELECT public.assistant_expire_arrival_drafts();'
    END)
   THEN RAISE EXCEPTION 'unexpected job'; END IF;
  END LOOP;
END $$;
-- A new transaction per statement reproduces visibility between scheduler attempts.
SELECT command FROM cron.job ORDER BY jobid
\gexec
CREATE TEMP TABLE first_tick AS SELECT report FROM public.assistant_owner_support_days;
DO $$ BEGIN
 IF (SELECT count(*) FROM first_tick)<>1 OR (SELECT count(*) FROM public.assistant_arrivals)<>1
 OR NOT EXISTS(SELECT FROM public.assistant_arrivals WHERE confirmed_at IS NOT NULL AND request_id=1)
 THEN RAISE EXCEPTION 'first tick did not produce report and retain confirmed pickup'; END IF;
END $$;
SELECT command FROM cron.job ORDER BY jobid
\gexec
SELECT command FROM cron.job ORDER BY jobid
\gexec
DO $$ BEGIN
 IF (SELECT count(*) FROM public.assistant_owner_support_days)<>1 OR EXISTS(SELECT FROM public.assistant_daily_failures)
 OR (SELECT count(*) FROM public.assistant_arrivals)<>1
 OR NOT EXISTS(SELECT FROM public.assistant_arrivals WHERE confirmed_at IS NOT NULL AND request_id=1)
 OR (SELECT report FROM public.assistant_owner_support_days) IS DISTINCT FROM (SELECT report FROM first_tick)
 THEN RAISE EXCEPTION 'owner snapshot or pickup mismatch on retry'; END IF;
END $$;
SELECT 'PASS three simulated executions per job, one frozen report, confirmed pickup retained, expired draft removed';
