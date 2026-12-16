-- CRITICAL. Production only, explicit activation approval required.
-- Confirm the project, both deployed Edge revisions, JWT gateway and Vault wiring first.
-- No config flag or lease is changed. Queue IDs do not prove successful execution.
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
  IF to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') IS NULL
    OR EXISTS (SELECT FROM cron.job
       WHERE jobname IN ('vinpoker-satellite-runner-v1','vinpoker-satellite-timeout-v1')
          OR command ILIKE '%dispatch_due_v1%')
    OR EXISTS (
      SELECT FROM (VALUES ('op_table_runner_secret'),('op_timeout_sweep_secret')) s(key_name)
      LEFT JOIN vault.decrypted_secrets v ON v.name=s.key_name
      GROUP BY s.key_name HAVING count(v.name)<>1
        OR count(*) FILTER (WHERE v.decrypted_secret<>'' AND v.decrypted_secret !~ '[[:space:]]')<>1
    )
  THEN RAISE EXCEPTION 'satellite_dispatch_activation_preflight'; END IF;
  PERFORM cron.schedule('vinpoker-satellite-runner-v1','5 seconds',
    'SELECT online_tournament_private.dispatch_due_v1(''runner'');');
  PERFORM cron.schedule('vinpoker-satellite-timeout-v1','15 seconds',
    'SELECT online_tournament_private.dispatch_due_v1(''timeout'');');
END $gate$;
COMMIT;
