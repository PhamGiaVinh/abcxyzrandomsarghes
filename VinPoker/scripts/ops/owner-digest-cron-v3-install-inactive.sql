-- CRITICAL: execute only on the approved target under the DB apply runbook.
-- Requires an existing pg_cron installation. Creates an INACTIVE job; enables no club.
\set ON_ERROR_STOP on
BEGIN;
DO $$
BEGIN
  IF current_user<>'postgres' OR NOT EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_cron') THEN
    RAISE EXCEPTION 'digest_cron_target_not_ready';END IF;
  IF md5(replace(pg_get_functiondef('private.run_due_owner_digest_v3()'::regprocedure),chr(13),''))
    <>'ab222c16508fc7dbf944438ef590049a' OR EXISTS(SELECT 1 FROM private.owner_digest_settings_v3 WHERE enabled) THEN
    RAISE EXCEPTION 'digest_cron_profile_or_enabled_settings';END IF;
  IF EXISTS(SELECT 1 FROM cron.job WHERE jobname='vinpoker-owner-digest-v3') THEN RAISE EXCEPTION 'digest_cron_job_collision';END IF;
END $$;
SELECT cron.schedule('vinpoker-owner-digest-v3','*/5 * * * *','SELECT private.run_due_owner_digest_v3();') AS digest_job_id \gset
SELECT cron.alter_job(:digest_job_id,active:=false);
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM cron.job WHERE jobname='vinpoker-owner-digest-v3' AND NOT active
    AND schedule='*/5 * * * *' AND command='SELECT private.run_due_owner_digest_v3();'
    AND database=current_database() AND username='postgres') THEN RAISE EXCEPTION 'digest_cron_inactive_receipt_missing';END IF;
END $$;
COMMIT;
