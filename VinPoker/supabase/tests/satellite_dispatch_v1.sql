-- Run after 512 in an idle isolated TEST DB. Never sends a network request.
BEGIN READ ONLY;
DO $test$
DECLARE
  target constant regprocedure := 'online_tournament_private.dispatch_due_v1(text)'::regprocedure;
  role_name text;
  kind text;
BEGIN
  IF current_user <> 'postgres' OR to_regnamespace('net') IS NOT NULL
    OR to_regnamespace('vault') IS NOT NULL OR to_regnamespace('cron') IS NOT NULL
  THEN RAISE EXCEPTION 'requires_isolated_test_without_extensions'; END IF;
  IF (SELECT prosecdef OR proowner <> 'postgres'::regrole FROM pg_proc WHERE oid=target)
    OR md5(replace(pg_get_functiondef(target),chr(13),'')) <> '25e5ade040b6d352cac9e97661bc3fa3'
  THEN RAISE EXCEPTION 'unexpected_dispatch_contract'; END IF;
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF has_function_privilege(role_name,target,'EXECUTE') THEN
      RAISE EXCEPTION 'unexpected_execute_grant';
    END IF;
  END LOOP;
  FOREACH kind IN ARRAY ARRAY['runner','timeout'] LOOP
    IF online_tournament_private.dispatch_due_v1(kind) IS NOT NULL THEN
      RAISE EXCEPTION 'unexpected_idle_queue';
    END IF;
  END LOOP;
  FOREACH kind IN ARRAY ARRAY['cash','',NULL] LOOP
    BEGIN
      PERFORM online_tournament_private.dispatch_due_v1(kind);
      RAISE EXCEPTION 'unexpected_dispatch_kind';
    EXCEPTION WHEN invalid_parameter_value THEN
      IF SQLERRM <> 'satellite_dispatch_invalid_kind' THEN RAISE; END IF;
    END;
  END LOOP;
END $test$;
ROLLBACK;
