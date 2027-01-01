-- CRITICAL controlled compensation. Stops future schedule/service entry, preserves history.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE j record;removed boolean;
BEGIN
  IF current_user<>'postgres'
    OR md5(replace(pg_get_functiondef('public.generate_owner_daily_digest_v3(uuid,date,uuid,text)'::regprocedure),chr(13),''))<>'ae305741a85b83bf5500e200d5ba38b0'
    OR md5(replace(pg_get_functiondef('private.run_due_owner_digest_v3()'::regprocedure),chr(13),''))<>'ab222c16508fc7dbf944438ef590049a' THEN
    RAISE EXCEPTION 'digest_scheduler_compensation_profile';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('owner-digest-due-runner-v3',0));
  IF to_regclass('cron.job') IS NOT NULL THEN
    FOR j IN EXECUTE 'SELECT jobid,command,database,username FROM cron.job WHERE jobname=''vinpoker-owner-digest-v3''' LOOP
      IF j.command<>'SELECT private.run_due_owner_digest_v3();' OR j.database<>current_database() OR j.username<>'postgres' THEN
        RAISE EXCEPTION 'digest_scheduler_compensation_job_drift';END IF;
      EXECUTE 'SELECT cron.unschedule($1)' INTO removed USING j.jobid;
      IF NOT removed THEN RAISE EXCEPTION 'digest_scheduler_unschedule_failed';END IF;
    END LOOP;
  END IF;
END $$;
UPDATE private.owner_digest_settings_v3 SET enabled=false WHERE enabled;
REVOKE ALL ON FUNCTION public.generate_owner_daily_digest_v3(uuid,date,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
-- No accepted snapshot, report, generation run, outbox or read permission is removed.
COMMIT;
