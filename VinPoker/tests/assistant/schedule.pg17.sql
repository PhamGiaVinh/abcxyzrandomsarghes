\i supabase/pending-migrations/20270129000016_assistant_daily_schedule.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 owner_id_test uuid:='91000000-0000-4000-8000-000000000001';
 agent uuid:='91000000-0000-4000-8000-000000000002';
 zone_name text; due date; snap jsonb;
BEGIN
 SELECT name INTO STRICT zone_name FROM pg_timezone_names WHERE name LIKE 'Etc/GMT%'
 AND extract(hour FROM statement_timestamp() AT TIME ZONE name) BETWEEN 8 AND 18 LIMIT 1;
 UPDATE public.club_settings SET timezone=zone_name WHERE club_id=a;
 due:=(statement_timestamp() AT TIME ZONE zone_name)::date-1;
 IF public.assistant_run_daily()<>0 THEN RAISE EXCEPTION 'not opt in'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 IF has_function_privilege('authenticated','public.assistant_run_daily()','EXECUTE')
 OR has_function_privilege('authenticated','public.assistant_build_day(uuid,date)','EXECUTE')
 THEN RAISE EXCEPTION 'worker exposed'; END IF;
 BEGIN
 PERFORM public.assistant_daily_schedule(a,true);
 RAISE EXCEPTION 'agent changed policy'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
 PERFORM public.assistant_owner_support(a,due);
 RAISE EXCEPTION 'agent read'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',owner_id_test::text,true);
 IF public.assistant_daily_schedule(a,NULL) OR NOT public.assistant_daily_schedule(a,true)
 THEN RAISE EXCEPTION 'opt in'; END IF;
 RESET ROLE;
 UPDATE public.clubs SET owner_id=agent WHERE id=a;
 IF public.assistant_run_daily()<>0 THEN RAISE EXCEPTION 'stale owner'; END IF;
 UPDATE public.clubs SET owner_id=owner_id_test WHERE id=a;
 SET LOCAL ROLE authenticated;
 IF public.assistant_daily_schedule(a,NULL) THEN RAISE EXCEPTION 'old policy revived'; END IF;
 PERFORM public.assistant_daily_schedule(a,true);
 RESET ROLE;
 IF public.assistant_run_daily()<>1 THEN RAISE EXCEPTION 'missed daily'; END IF;
 IF public.assistant_run_daily()<>0 THEN RAISE EXCEPTION 'duplicate'; END IF;
 SET LOCAL ROLE authenticated;
 snap:=public.assistant_owner_support(a,due);
 IF snap->>'day' IS DISTINCT FROM due::text OR NOT (snap ?& ARRAY['feedback','activity','sources'])
 THEN RAISE EXCEPTION 'report mismatch'; END IF;
 IF public.assistant_daily_schedule(a,false) OR public.assistant_daily_schedule(a,NULL) THEN RAISE EXCEPTION 'disable'; END IF;
END $$;
SELECT 'PASS owner opt-in, owner transfer, single generation, manual read and disable';
