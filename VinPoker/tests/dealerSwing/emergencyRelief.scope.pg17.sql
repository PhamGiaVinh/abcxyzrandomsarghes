-- Run in a disposable database transaction with test.assignment, test.candidate
-- and test.foreign_candidate set to synthetic fixture UUIDs. Always roll back.
DO $test$
DECLARE
 a public.dealer_assignments%ROWTYPE;
 b public.dealer_attendance%ROWTYPE;
 other public.dealer_attendance%ROWTYPE;
 fn regprocedure := 'public.worker_reserve_emergency_relief_v1(uuid,uuid,uuid,uuid,integer,timestamptz,uuid)'::regprocedure;
 result jsonb;
BEGIN
 IF current_database() NOT LIKE 'vinpoker_test_%' THEN RAISE EXCEPTION 'test database required'; END IF;
 SELECT * INTO STRICT a FROM public.dealer_assignments WHERE id=current_setting('test.assignment')::uuid;
 SELECT * INTO STRICT b FROM public.dealer_attendance WHERE id=current_setting('test.candidate')::uuid;
 SELECT * INTO STRICT other FROM public.dealer_attendance WHERE id=current_setting('test.foreign_candidate')::uuid;
 IF NOT EXISTS(SELECT 1 FROM public.dealers WHERE id=other.dealer_id AND club_id<>a.club_id)
 OR other.current_state IS DISTINCT FROM 'available' THEN RAISE EXCEPTION 'foreign fixture required'; END IF;
 IF has_function_privilege('anon',fn,'execute') OR has_function_privilege('authenticated',fn,'execute')
 OR NOT has_function_privilege('service_role',fn,'execute') THEN RAISE EXCEPTION 'worker ACL mismatch'; END IF;
 PERFORM set_config('request.jwt.claims','{"role":"authenticated"}',true);
 BEGIN
  PERFORM public.worker_reserve_emergency_relief_v1(a.club_id,a.table_id,a.table_session_id,a.id,a.version,a.last_swing_attempted_at,b.id);
  RAISE EXCEPTION 'unexpected actor success';
 EXCEPTION WHEN insufficient_privilege THEN
  IF SQLERRM <> 'SWING_WORKER_FORBIDDEN' THEN RAISE; END IF;
 END;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 PERFORM set_config('request.headers','{}',true);
 UPDATE public.club_settings SET auto_swing_enabled=false WHERE club_id=a.club_id;
 BEGIN
  PERFORM public.worker_reserve_emergency_relief_v1(a.club_id,a.table_id,a.table_session_id,a.id,a.version,a.last_swing_attempted_at,b.id);
  RAISE EXCEPTION 'automatic reservation while disabled';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'AUTO_SWING_OFF' THEN RAISE; END IF;
 END;
 UPDATE public.club_settings SET auto_swing_enabled=true WHERE club_id=a.club_id;
 BEGIN
  PERFORM public.worker_reserve_emergency_relief_v1(a.club_id,a.table_id,gen_random_uuid(),a.id,a.version,a.last_swing_attempted_at,b.id);
  RAISE EXCEPTION 'unexpected session success';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'EMERGENCY_SESSION_MISMATCH' THEN RAISE; END IF;
 END;
 result:=public.worker_reserve_emergency_relief_v1(a.club_id,a.table_id,a.table_session_id,a.id,a.version,a.last_swing_attempted_at,other.id);
 IF result->>'outcome' IS DISTINCT FROM 'candidate_changed' THEN RAISE EXCEPTION 'cross-club reservation'; END IF;
 result:=public.worker_reserve_emergency_relief_v1(a.club_id,a.table_id,a.table_session_id,a.id,a.version,a.last_swing_attempted_at - interval '1 second',b.id);
 IF result->>'outcome' IS DISTINCT FROM 'assignment_changed' THEN RAISE EXCEPTION 'stale attempt'; END IF;
 IF EXISTS(SELECT 1 FROM public.dealer_assignments x WHERE id=a.id AND x IS DISTINCT FROM a)
 OR EXISTS(SELECT 1 FROM public.dealer_attendance x WHERE (id=b.id AND x IS DISTINCT FROM b) OR (id=other.id AND x IS DISTINCT FROM other))
 THEN RAISE EXCEPTION 'rejected requests wrote data'; END IF;
 result:=public.worker_reserve_emergency_relief_v1(a.club_id,a.table_id,a.table_session_id,a.id,a.version,a.last_swing_attempted_at,b.id);
 IF result->>'outcome' IS DISTINCT FROM 'reserved' THEN RAISE EXCEPTION 'positive control failed'; END IF;
END;
$test$;
