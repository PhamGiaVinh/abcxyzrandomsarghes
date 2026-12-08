-- CRITICAL approved target only. Candidate 10-second cadence; latency is not qualified.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
  IF current_user<>'postgres' OR NOT EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_cron') THEN RAISE EXCEPTION 'registration_notice_cron_not_ready';END IF;
  IF md5(replace(pg_get_functiondef('private.deliver_registration_receipt_notices_v1()'::regprocedure),chr(13),''))<>'7c78f7a36a485dfe8d874525f0e520ed'
    OR EXISTS(SELECT 1 FROM private.registration_notice_settings_v1 WHERE enabled) THEN RAISE EXCEPTION 'registration_notice_cron_profile';END IF;
  IF EXISTS(SELECT 1 FROM cron.job WHERE jobname='vinpoker-registration-receipt-notice-v1') THEN RAISE EXCEPTION 'registration_notice_cron_collision';END IF;
END $$;
SELECT cron.schedule('vinpoker-registration-receipt-notice-v1','10 seconds','SELECT private.deliver_registration_receipt_notices_v1();') AS registration_notice_job_id \gset
SELECT cron.alter_job(:registration_notice_job_id,active:=false);
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM cron.job WHERE jobname='vinpoker-registration-receipt-notice-v1' AND NOT active
    AND schedule='10 seconds' AND command='SELECT private.deliver_registration_receipt_notices_v1();'
    AND database=current_database() AND username='postgres') THEN RAISE EXCEPTION 'registration_notice_inactive_receipt';END IF;
END $$;
COMMIT;
