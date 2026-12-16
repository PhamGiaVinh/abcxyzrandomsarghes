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
  -- Bind activation to the reviewed RPC signatures, definitions and effective grants.
  -- An extra overload can make a named PostgREST request ambiguous.
  IF EXISTS (
    WITH expected(name, definition_md5, player_access, worker_access) AS (VALUES
      ('op_is_enabled', '6e1b08a68d8763e026e5ca59862a23e0', true, true),
      ('op_tournament_action_context_v1', '06e4a6894a1ccb1da6c180d08b33cc7a', false, true),
      ('op_tournament_get_action_receipt_v1', '7013b763988c6123b91cc15a4691bc6a', true, false),
      ('op_tournament_prepare_tick_v1', '0a80b30ddd60e8858b502f72d3afc0a2', false, true),
      ('op_tournament_prepare_tick_v2', '860b5da7f42a0ff399169196f3048a12', false, true),
      ('op_tournament_runner_jobs_v1', '21c1e8f4bd90e9b22f0335bfb072b085', false, true),
      ('op_tournament_start_hand_v1', '9f16d5adfd2f065dac36f4bd3b21e09e', false, true),
      ('op_tournament_submit_action_v1', 'cb7ede29f6007b033cc4e584fa194db9', false, true),
      ('op_tournament_timeout_commit_v1', 'b0e955bff9e8ceee14958f6c2b3a404a', false, true),
      ('op_tournament_timeout_context_v1', '69d212fea3d96d9c2f7684f2fa48ceb3', false, true),
      ('op_tournament_timeout_jobs_v1', '3f830aa611bc89b4e765a04c202b3f7a', false, true)
    )
    SELECT FROM expected e
    LEFT JOIN pg_proc p ON p.pronamespace='public'::regnamespace AND p.proname=e.name
    WHERE p.oid IS NULL OR p.prokind <> 'f' OR p.proowner <> 'postgres'::regrole
       OR NOT p.prosecdef
       OR has_function_privilege('anon',p.oid,'EXECUTE')
       OR has_function_privilege('authenticated',p.oid,'EXECUTE') IS DISTINCT FROM e.player_access
       OR has_function_privilege('service_role',p.oid,'EXECUTE') IS DISTINCT FROM e.worker_access
       OR md5(replace(pg_get_functiondef(p.oid),chr(13),'')) IS DISTINCT FROM e.definition_md5
  ) OR md5(replace(pg_get_functiondef('online_tournament_private.settle_hand_v1(uuid)'::regprocedure),chr(13),''))
       IS DISTINCT FROM '6007e34d4aff7b7c8124b9f222b812b7'
  THEN RAISE EXCEPTION 'satellite_dispatch_dependency_drift'; END IF;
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
