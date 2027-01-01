-- Owned native SQL tests. Explicit times exercise the pure eligibility function;
-- the real runner always captures its own clock and accepts no clock/actor input.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
  IF current_database() !~ '^vinpoker_digest_scheduler_' OR current_user<>'postgres'
    OR EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_net') THEN RAISE EXCEPTION 'scheduler_test_target_rejected'; END IF;
END $$;
CREATE TEMP TABLE scheduler_inputs(club_id uuid);
INSERT INTO scheduler_inputs VALUES(:'club_id');
SAVEPOINT core_cases;
DO $tests$
DECLARE c uuid;tz text;d date;x jsonb;before_count bigint;v record;
BEGIN
  FOR v IN SELECT * FROM (VALUES
    ('UTC','2026-01-02 07:00+00'::timestamptz,'2026-01-01'::date),
    ('UTC','2026-01-02 06:59+00'::timestamptz,NULL::date),
    ('UTC','2026-01-02 06:00+00'::timestamptz,'2025-12-31'::date),
    ('UTC','2026-01-02 05:59+00'::timestamptz,'2025-12-31'::date),
    ('America/New_York','2026-03-08 07:00 America/New_York'::timestamptz,'2026-03-07'::date),
    ('America/New_York','2026-11-01 07:00 America/New_York'::timestamptz,'2026-10-31'::date)
  ) t(zone,at_time,expected) LOOP
    IF private.owner_digest_due_business_date_v3(v.zone,v.at_time) IS DISTINCT FROM v.expected THEN
      RAISE EXCEPTION 'due_boundary_mismatch:%',v; END IF;
  END LOOP;
  IF private.owner_digest_due_business_date_v3('not/a/timezone',now()) IS NOT NULL
    OR private.owner_digest_due_business_date_v3('UTC','infinity') IS NOT NULL THEN RAISE EXCEPTION 'invalid_due_input'; END IF;
  SELECT club_id INTO c FROM scheduler_inputs;
  SELECT count(*) INTO before_count FROM private.owner_digest_snapshots_v3;
  x:=private.run_due_owner_digest_v3();
  IF x->>'status'<>'ok' OR (x->>'processed')::integer<>0
    OR (SELECT count(*) FROM private.owner_digest_snapshots_v3)<>before_count THEN RAISE EXCEPTION 'disabled_schedule_wrote_report';END IF;
  SELECT name INTO STRICT tz FROM pg_timezone_names WHERE name LIKE 'Etc/GMT%'
    AND extract(hour FROM clock_timestamp() AT TIME ZONE name) BETWEEN 8 AND 22
    ORDER BY name LIMIT 1;
  d:=private.owner_digest_due_business_date_v3(tz,clock_timestamp());
  IF d IS NULL THEN RAISE EXCEPTION 'real_clock_fixture_not_due';END IF;
  INSERT INTO private.owner_digest_settings_v3(club_id,enabled,effective_timezone) VALUES(c,true,tz)
    ON CONFLICT(club_id) DO UPDATE SET enabled=true,effective_timezone=excluded.effective_timezone;
  x:=private.run_due_owner_digest_v3();
  IF (x->>'processed')::integer<>1 OR (x->>'created')::integer<>1 THEN RAISE EXCEPTION 'enabled_schedule_not_created:%',x;END IF;
  IF NOT EXISTS(SELECT 1 FROM private.owner_digest_generation_runs_v3 WHERE club_id=c AND business_date=d AND mode='scheduled' AND status='CREATED') THEN
    RAISE EXCEPTION 'scheduled_run_missing'; END IF;
  x:=private.run_due_owner_digest_v3();
  IF (x->>'processed')::integer<>0 THEN RAISE EXCEPTION 'successful_day_rescheduled';END IF;
  IF has_function_privilege('anon','private.run_due_owner_digest_v3()','EXECUTE')
    OR has_function_privilege('authenticated','private.run_due_owner_digest_v3()','EXECUTE')
    OR has_function_privilege('service_role','private.run_due_owner_digest_v3()','EXECUTE') THEN RAISE EXCEPTION 'private_scheduler_exposed';END IF;
  IF has_function_privilege('service_role','private.generate_owner_daily_digest_core_v3(uuid,date,uuid,text)','EXECUTE')
    OR has_function_privilege('authenticated','private.generate_owner_daily_digest_core_v3(uuid,date,uuid,text)','EXECUTE') THEN
    RAISE EXCEPTION 'private_core_exposed';END IF;
  RAISE NOTICE 'DIGEST_SCHEDULER_NATIVE_CORE_PASS';
END $tests$;
ROLLBACK TO SAVEPOINT core_cases;
ALTER TABLE private.owner_digest_outbox_v3 ADD CONSTRAINT scheduler_test_failed_club
  CHECK(club_id<>'d1a10000-0000-4000-8000-000000000002'::uuid) NOT VALID;
DO $isolation$
DECLARE c uuid;tz text;x jsonb;
BEGIN
  SELECT club_id INTO c FROM scheduler_inputs;
  IF c<>'d1a10000-0000-4000-8000-000000000002'::uuid THEN RAISE EXCEPTION 'wrong_owned_isolation_fixture';END IF;
  SELECT name INTO STRICT tz FROM pg_timezone_names WHERE name LIKE 'Etc/GMT%'
    AND extract(hour FROM clock_timestamp() AT TIME ZONE name) BETWEEN 8 AND 22 ORDER BY name LIMIT 1;
  INSERT INTO private.owner_digest_settings_v3(club_id,enabled,effective_timezone)
    VALUES(c,true,tz),('af8ee4a3-1b26-47ff-8782-df855f4b3dbe',true,tz);
  x:=private.run_due_owner_digest_v3();
  IF (x->>'processed')::integer<>2 OR (x->>'created')::integer<>1 OR (x->>'failed')::integer<>1
    OR EXISTS(SELECT 1 FROM private.owner_digest_snapshots_v3 WHERE club_id=c) THEN RAISE EXCEPTION 'failed_club_blocked_healthy_or_partially_published:%',x;END IF;
  ALTER TABLE private.owner_digest_outbox_v3 DROP CONSTRAINT scheduler_test_failed_club;
  x:=private.run_due_owner_digest_v3();
  IF (x->>'processed')::integer<>1 OR (x->>'created')::integer<>1 THEN RAISE EXCEPTION 'failed_club_did_not_retry:%',x;END IF;
  RAISE NOTICE 'DIGEST_SCHEDULER_NATIVE_FAILURE_ISOLATION_PASS';
END $isolation$;
ROLLBACK;
