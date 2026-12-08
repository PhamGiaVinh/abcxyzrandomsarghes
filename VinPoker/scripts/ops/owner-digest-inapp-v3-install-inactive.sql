-- CRITICAL: approved target only. Does not enable any recipient or push transport.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
  IF current_user<>'postgres' OR NOT EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_cron') THEN RAISE EXCEPTION 'digest_inapp_cron_not_ready';END IF;
  IF md5(replace(pg_get_functiondef('private.deliver_owner_digest_inapp_v3()'::regprocedure),chr(13),''))<>'2fd24179e8f40f1579284dfbf44ea1e0'
    OR EXISTS(SELECT 1 FROM private.owner_digest_settings_v3 WHERE notifications_enabled) THEN RAISE EXCEPTION 'digest_inapp_cron_profile';END IF;
  IF EXISTS(SELECT 1 FROM cron.job WHERE jobname='vinpoker-owner-digest-inapp-v3') THEN RAISE EXCEPTION 'digest_inapp_cron_collision';END IF;
END $$;
SELECT cron.schedule('vinpoker-owner-digest-inapp-v3','*/5 * * * *','SELECT private.deliver_owner_digest_inapp_v3();') AS digest_inapp_job_id \gset
SELECT cron.alter_job(:digest_inapp_job_id,active:=false);
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM cron.job WHERE jobname='vinpoker-owner-digest-inapp-v3' AND NOT active
    AND schedule='*/5 * * * *' AND command='SELECT private.deliver_owner_digest_inapp_v3();'
    AND database=current_database() AND username='postgres') THEN RAISE EXCEPTION 'digest_inapp_cron_inactive_receipt';END IF;
END $$;
COMMIT;
