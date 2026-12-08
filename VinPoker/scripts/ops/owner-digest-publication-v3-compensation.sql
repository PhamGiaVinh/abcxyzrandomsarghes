-- Controlled compensation: disable future generation, preserve accepted history and reads.
-- Production execution requires the exact target/release approval and DB apply runbook.
\set ON_ERROR_STOP on
BEGIN;
DO $$
BEGIN
  IF current_user<>'postgres' OR
    md5(replace(pg_get_functiondef('public.generate_owner_daily_digest_v3(uuid,date,uuid,text)'::regprocedure),chr(13),''))
      <>'cd4d58b9a816608c50c491f825e37af3' THEN
    RAISE EXCEPTION 'digest_publication_compensation_profile_rejected';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.generate_owner_daily_digest_v3(uuid,date,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.owner_digest_settings_v3 SET enabled=false WHERE enabled;
-- Do not restore NOT NULL columns, broaden write grants, delete snapshots/outbox/runs,
-- or apply the earlier source-kernel DROP compensation after publication is installed.
COMMIT;
