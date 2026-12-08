-- Stops future in-app attempts; never removes prior notifications, reports or audit.
-- For complete feature rollback also execute the reviewed scheduler compensation.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE j record;removed boolean;
BEGIN
  IF current_user<>'postgres' OR md5(replace(pg_get_functiondef('private.deliver_owner_digest_inapp_v3()'::regprocedure),chr(13),''))<>'2fd24179e8f40f1579284dfbf44ea1e0' THEN
    RAISE EXCEPTION 'digest_inapp_compensation_profile';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('owner-digest-inapp-delivery-v3',0));
  IF to_regclass('cron.job') IS NOT NULL THEN
    FOR j IN EXECUTE 'SELECT jobid,command,database,username FROM cron.job WHERE jobname=''vinpoker-owner-digest-inapp-v3''' LOOP
      IF j.command<>'SELECT private.deliver_owner_digest_inapp_v3();' OR j.database<>current_database() OR j.username<>'postgres' THEN
        RAISE EXCEPTION 'digest_inapp_compensation_job_drift';END IF;
      EXECUTE 'SELECT cron.unschedule($1)' INTO removed USING j.jobid;
      IF NOT removed THEN RAISE EXCEPTION 'digest_inapp_unschedule_failed';END IF;
    END LOOP;
  END IF;
END $$;
UPDATE private.owner_digest_settings_v3 SET notifications_enabled=false WHERE notifications_enabled;
COMMIT;
