-- CRITICAL. Install only. No cron job or change to the cash table schedules.
-- Activation and rollback are separate owner-gated maintenance scripts.
BEGIN;
DO $check$
BEGIN
  IF current_user <> 'postgres'
    OR md5(replace(pg_get_functiondef('public.op_tournament_runner_jobs_v1(integer)'::regprocedure),chr(13),''))
      IS DISTINCT FROM '21c1e8f4bd90e9b22f0335bfb072b085'
    OR md5(replace(pg_get_functiondef('public.op_tournament_timeout_jobs_v1(integer)'::regprocedure),chr(13),''))
      IS DISTINCT FROM '3f830aa611bc89b4e765a04c202b3f7a'
    OR md5(replace(pg_get_functiondef('public.op_is_enabled()'::regprocedure),chr(13),''))
      IS DISTINCT FROM '6e1b08a68d8763e026e5ca59862a23e0'
    OR EXISTS (SELECT FROM pg_proc WHERE pronamespace='online_tournament_private'::regnamespace
               AND proname='dispatch_due_v1')
  THEN RAISE EXCEPTION 'satellite_dispatch_parent_drift'; END IF;
END $check$;

CREATE FUNCTION online_tournament_private.dispatch_due_v1(p_kind text)
RETURNS bigint LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $dispatch$
DECLARE
  due jsonb;
  endpoint text;
  key_name text;
  bearer text;
  request_id bigint;
BEGIN
  IF current_user <> 'postgres' THEN RAISE insufficient_privilege; END IF;
  CASE p_kind
    WHEN 'runner' THEN
      endpoint := 'online-poker-table-runner';
      key_name := 'op_table_runner_secret';
    WHEN 'timeout' THEN
      endpoint := 'online-poker-timeout-sweep';
      key_name := 'op_timeout_sweep_secret';
    ELSE RAISE EXCEPTION 'satellite_dispatch_invalid_kind' USING ERRCODE='22023';
  END CASE;
  IF public.op_is_enabled() IS NOT TRUE THEN RETURN NULL; END IF;
  -- Eligibility comes from the same lease, round and clock checks as Edge.
  -- Neither the dispatcher nor its schedules may acquire or renew a lease.
  due := CASE WHEN p_kind='runner' THEN public.op_tournament_runner_jobs_v1(1)
              ELSE public.op_tournament_timeout_jobs_v1(1) END;
  IF jsonb_typeof(due->'jobs') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'satellite_dispatch_invalid_jobs';
  END IF;
  IF jsonb_array_length(due->'jobs')=0 THEN RETURN NULL; END IF;

  SELECT decrypted_secret INTO STRICT bearer FROM vault.decrypted_secrets WHERE name=key_name;
  IF bearer IS NULL OR bearer ~ '[[:space:]]' OR bearer='' THEN
    RAISE EXCEPTION 'satellite_dispatch_invalid_credential';
  END IF;
  -- Pin the production origin. No request input or session setting selects a host.
  SELECT net.http_post(
    url := 'https://orlesggcjamwuknxwcpk.supabase.co/functions/v1/' || endpoint,
    headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||bearer),
    body := '{"onlyTournament":true}'::jsonb,
    timeout_milliseconds := 5000
  ) INTO request_id;
  IF request_id IS NULL THEN RAISE EXCEPTION 'satellite_dispatch_not_queued'; END IF;
  RETURN request_id;
END $dispatch$;
REVOKE ALL ON FUNCTION online_tournament_private.dispatch_due_v1(text)
  FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
