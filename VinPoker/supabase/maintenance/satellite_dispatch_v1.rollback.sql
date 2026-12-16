-- CRITICAL. Stop only the approved jobs. Allow already queued requests to drain.
-- No gameplay, financial, lease, receipt or historical rows are reversed.
BEGIN;
DO $gate$
DECLARE
  target constant regprocedure := 'online_tournament_private.dispatch_due_v1(text)'::regprocedure;
  job record;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('satellite_dispatch_v1',0));
  IF current_user <> 'postgres'
    OR md5(replace(pg_get_functiondef(target),chr(13),'')) IS DISTINCT FROM '25e5ade040b6d352cac9e97661bc3fa3'
    OR (SELECT proowner FROM pg_proc WHERE oid=target) <> 'postgres'::regrole
    OR has_function_privilege('anon',target,'EXECUTE')
    OR has_function_privilege('authenticated',target,'EXECUTE')
    OR has_function_privilege('service_role',target,'EXECUTE')
  THEN RAISE EXCEPTION 'satellite_dispatch_contract_drift'; END IF;
  IF to_regclass('cron.job') IS NOT NULL THEN
    FOR job IN SELECT * FROM cron.job
      WHERE jobname IN ('vinpoker-satellite-runner-v1','vinpoker-satellite-timeout-v1')
         OR command ILIKE '%dispatch_due_v1%'
    LOOP
      IF job.username IS DISTINCT FROM 'postgres' OR job.database IS DISTINCT FROM current_database()
         OR job.command IS DISTINCT FROM (CASE job.jobname
           WHEN 'vinpoker-satellite-runner-v1' THEN 'SELECT online_tournament_private.dispatch_due_v1(''runner'');'
           WHEN 'vinpoker-satellite-timeout-v1' THEN 'SELECT online_tournament_private.dispatch_due_v1(''timeout'');'
           ELSE NULL END)
      THEN RAISE EXCEPTION 'satellite_dispatch_job_drift'; END IF;
      IF NOT cron.unschedule(job.jobid) THEN RAISE EXCEPTION 'satellite_dispatch_stop_failed'; END IF;
    END LOOP;
  END IF;
END $gate$;
DROP FUNCTION online_tournament_private.dispatch_due_v1(text);
COMMIT;
