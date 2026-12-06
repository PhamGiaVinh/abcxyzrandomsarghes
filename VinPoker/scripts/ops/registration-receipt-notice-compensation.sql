-- Disable future delivery, preserve paid seats, receipts and immutable notice history.
-- Do not restore the old synchronous push INSERT into the money/seat transaction.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE j record;removed boolean;
BEGIN
  IF current_user<>'postgres' OR md5(replace(pg_get_functiondef('private.deliver_registration_receipt_notices_v1()'::regprocedure),chr(13),''))<>'7c78f7a36a485dfe8d874525f0e520ed' THEN
    RAISE EXCEPTION 'registration_notice_compensation_profile';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('registration-receipt-notice-v1',0));
  IF to_regclass('cron.job') IS NOT NULL THEN
    FOR j IN EXECUTE 'SELECT jobid,command,database,username FROM cron.job WHERE jobname=''vinpoker-registration-receipt-notice-v1''' LOOP
      IF j.command<>'SELECT private.deliver_registration_receipt_notices_v1();' OR j.database<>current_database() OR j.username<>'postgres' THEN
        RAISE EXCEPTION 'registration_notice_compensation_job_drift';END IF;
      EXECUTE 'SELECT cron.unschedule($1)' INTO removed USING j.jobid;
      IF NOT removed THEN RAISE EXCEPTION 'registration_notice_unschedule_failed';END IF;
    END LOOP;
  END IF;
END $$;
UPDATE private.registration_notice_settings_v1 SET enabled=false WHERE enabled;
COMMIT;
