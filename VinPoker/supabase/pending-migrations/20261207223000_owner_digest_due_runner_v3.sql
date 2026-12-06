-- CRITICAL / HOLD. Internal DB-owner scheduler; no Cron job is installed/enabled here.
-- CLI-created file moved to pending and ordered after publication dependency.
BEGIN;
DO $guard$
DECLARE definition text;needle text:=$needle$IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'digest_generate_forbidden' USING ERRCODE='42501';END IF;$needle$;
BEGIN
  IF current_user<>'postgres' OR
    md5(replace(pg_get_functiondef('public.generate_owner_daily_digest_v3(uuid,date,uuid,text)'::regprocedure),chr(13),''))<>'cd4d58b9a816608c50c491f825e37af3' THEN
    RAISE EXCEPTION 'digest_scheduler_authority_drift';END IF;
  IF to_regprocedure('private.generate_owner_daily_digest_core_v3(uuid,date,uuid,text)') IS NOT NULL
    OR to_regprocedure('private.owner_digest_due_business_date_v3(text,timestamptz)') IS NOT NULL
    OR to_regprocedure('private.run_due_owner_digest_v3()') IS NOT NULL THEN RAISE EXCEPTION 'digest_scheduler_catalog_collision';END IF;
  -- Preserve the reviewed transaction verbatim behind two explicit entry boundaries:
  -- human-facing service RPC checks its JWT role; private Cron path is DB-owner only.
  definition:=replace(pg_get_functiondef('public.generate_owner_daily_digest_v3(uuid,date,uuid,text)'::regprocedure),chr(13),'');
  IF position(needle IN definition)=0 THEN RAISE EXCEPTION 'digest_scheduler_entry_guard_missing';END IF;
  definition:=replace(definition,'FUNCTION public.generate_owner_daily_digest_v3(','FUNCTION private.generate_owner_daily_digest_core_v3(');
  definition:=replace(definition,needle,'NULL; -- Owner-only private core; no caller role emulation.');
  EXECUTE definition;
END $guard$;
REVOKE ALL ON FUNCTION private.generate_owner_daily_digest_core_v3(uuid,date,uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.generate_owner_daily_digest_v3(p_club_id uuid,p_business_date date,p_request_id uuid,p_mode text DEFAULT 'manual')
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'digest_generate_forbidden' USING ERRCODE='42501';END IF;
  RETURN private.generate_owner_daily_digest_core_v3(p_club_id,p_business_date,p_request_id,p_mode);
END $$;
REVOKE ALL ON FUNCTION public.generate_owner_daily_digest_v3(uuid,date,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.generate_owner_daily_digest_v3(uuid,date,uuid,text) TO service_role;

CREATE FUNCTION private.owner_digest_due_business_date_v3(p_timezone text,p_as_of timestamptz)
RETURNS date LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE local_now timestamp;business_day date;due_at timestamptz;window_end timestamptz;
BEGIN
  IF p_as_of IS NULL OR NOT isfinite(p_as_of) OR p_timezone IS NULL
    OR NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=p_timezone) THEN RETURN NULL;END IF;
  local_now:=p_as_of AT TIME ZONE p_timezone;
  business_day:=local_now::date-1;
  IF local_now::time<time '07:00' THEN business_day:=business_day-1;END IF;
  due_at:=((business_day+1)+time '07:00') AT TIME ZONE p_timezone;
  window_end:=((business_day+1)+time '06:00') AT TIME ZONE p_timezone;
  -- Match the producer's existing bound: no window ending more than 24h ago.
  IF p_as_of<due_at OR window_end<p_as_of-interval '24 hours' THEN RETURN NULL;END IF;
  RETURN business_day;
END $$;
REVOKE ALL ON FUNCTION private.owner_digest_due_business_date_v3(text,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.run_due_owner_digest_v3()
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog,public,private AS $$
DECLARE at_time timestamptz;candidate record;r jsonb;processed integer:=0;created integer:=0;reused integer:=0;failed integer:=0;
BEGIN
  IF current_user<>'postgres' THEN RAISE EXCEPTION 'digest_scheduler_forbidden' USING ERRCODE='42501';END IF;
  IF NOT pg_try_advisory_xact_lock(hashtextextended('owner-digest-due-runner-v3',0)) THEN
    RETURN jsonb_build_object('status','busy','processed',0);END IF;
  at_time:=clock_timestamp();
  FOR candidate IN
    SELECT s.club_id,d.business_day,history.last_attempt
    FROM private.owner_digest_settings_v3 s
    CROSS JOIN LATERAL(SELECT private.owner_digest_due_business_date_v3(s.effective_timezone,at_time) AS business_day) d
    LEFT JOIN LATERAL(SELECT max(finished_at) AS last_attempt FROM private.owner_digest_generation_runs_v3
      WHERE club_id=s.club_id AND business_date=d.business_day AND mode='scheduled') history ON true
    WHERE s.enabled AND d.business_day IS NOT NULL AND NOT EXISTS(
      SELECT 1 FROM private.owner_digest_generation_runs_v3 g WHERE g.club_id=s.club_id
        AND g.business_date=d.business_day AND g.mode='scheduled' AND g.status IN('CREATED','UNCHANGED_REUSED'))
    ORDER BY history.last_attempt NULLS FIRST,s.club_id LIMIT 50
  LOOP
    r:=private.generate_owner_daily_digest_core_v3(candidate.club_id,candidate.business_day,gen_random_uuid(),'scheduled');
    processed:=processed+1;
    IF r->>'status'='created' THEN created:=created+1;
    ELSIF r->>'status'='unchanged' THEN reused:=reused+1;
    ELSIF r->>'status'='failed' THEN failed:=failed+1;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('status','ok','processed',processed,'created',created,'reused',reused,'failed',failed);
END $$;
REVOKE ALL ON FUNCTION private.run_due_owner_digest_v3() FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
