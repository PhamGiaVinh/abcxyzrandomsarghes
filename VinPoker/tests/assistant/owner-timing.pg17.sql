-- Fresh schema clone only. All reports and opt-ins roll back.
BEGIN;
DO $$ BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
 OR (SELECT count(*) FROM public.clubs)<>2 OR EXISTS(SELECT FROM public.assistant_owner_support_days)
 OR EXISTS(SELECT FROM public.assistant_daily_optins)
 THEN RAISE EXCEPTION 'fresh archive required'; END IF;
END $$;
SET LOCAL track_functions='all';
SET LOCAL lock_timeout='1s';
SET LOCAL statement_timeout='10s';
UPDATE public.club_settings SET timezone=(
 SELECT name FROM pg_timezone_names WHERE name LIKE 'Etc/GMT%'
 AND extract(hour FROM statement_timestamp() AT TIME ZONE name) BETWEEN 9 AND 16
 AND name<>club_settings.timezone AND utc_offset<>(statement_timestamp() AT TIME ZONE club_settings.timezone -
   (statement_timestamp() AT TIME ZONE 'UTC')) LIMIT 1
) WHERE club_id='92000000-0000-4000-8000-000000000002';
INSERT INTO public.assistant_daily_optins(club_id,owner_id,digest_v2_enabled)
 SELECT id,owner_id,true FROM public.clubs;
DO $$ DECLARE started timestamptz:=clock_timestamp(); n int;
BEGIN
 SELECT count(*) INTO n FROM pg_catalog.pg_timezone_names;
 IF n<1 THEN RAISE EXCEPTION 'missing zones'; END IF;
 PERFORM set_config('fixture.zone_ms',(extract(epoch FROM clock_timestamp()-started)*1000)::text,true);
END $$;
SELECT 'TIME catalog ms '||current_setting('fixture.zone_ms');
SELECT 'TIME create ms '||round(extract(epoch FROM clock_timestamp()-statement_timestamp())*1000,2)
 FROM (SELECT public.assistant_run_daily() AS n) r WHERE n=2;
CREATE TEMP TABLE original AS SELECT * FROM public.assistant_owner_support_days;
DO $$ BEGIN
 IF (SELECT count(DISTINCT report->>'timezone') FROM original)<>2 OR
 (SELECT count(*) FROM original d JOIN public.club_settings s USING(club_id)
  WHERE d.report->>'timezone'=s.timezone AND d.business_day=(statement_timestamp() AT TIME ZONE s.timezone)::date-1
    AND d.revision=1 AND d.digest_v2 IS NOT NULL
    AND (d.report->>'start')::timestamptz=(d.business_day+time '06:00') AT TIME ZONE s.timezone)<>2
 THEN RAISE EXCEPTION 'missing or incorrect local day'; END IF;
END $$;
SELECT 'TIME replay ms '||round(extract(epoch FROM clock_timestamp()-statement_timestamp())*1000,2)
 FROM (SELECT public.assistant_run_daily() AS n) r WHERE n=0;
DO $$ BEGIN
 IF EXISTS(SELECT FROM public.assistant_daily_failures)
 OR (SELECT count(*) FROM public.assistant_owner_support_days)<>2
 OR EXISTS(SELECT FROM original o LEFT JOIN public.assistant_owner_support_days d USING(club_id)
   WHERE to_jsonb(o) IS DISTINCT FROM to_jsonb(d))
 THEN RAISE EXCEPTION 'replay drift'; END IF;
END $$;
SELECT 'TIME '||funcname||' calls '||calls||' self ms '||round(self_time::numeric,2)||' total ms '||round(total_time::numeric,2)
 FROM pg_stat_xact_user_functions WHERE schemaname='public' AND funcname LIKE 'assistant_%'
 ORDER BY self_time DESC LIMIT 8;
SELECT 'PASS two local days, matching V2, no duplicate revision or failure';
\if :optimized
-- Exercise the private scheduled path, manual read and eligibility checks.
DO $$ DECLARE club uuid; zone text; due date; saved jsonb; actor text;
BEGIN
 SELECT o.club_id,o.business_day,o.report,s.timezone INTO STRICT club,due,saved,zone
 FROM original o JOIN public.club_settings s USING(club_id) WHERE o.club_id='92000000-0000-4000-8000-000000000001';
 FOREACH actor IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_function_privilege(actor,'public.assistant_build_day_scoped(uuid,date,text)','EXECUTE')
    OR has_function_privilege(actor,'public.assistant_run_daily()','EXECUTE')
    OR has_function_privilege(actor,'public.assistant_build_day(uuid,date)','EXECUTE')
   THEN RAISE EXCEPTION 'unexpected daily grant'; END IF;
 END LOOP;
 IF public.assistant_build_day(club,due) IS DISTINCT FROM saved THEN RAISE EXCEPTION 'manual replay drift'; END IF;
 BEGIN
   PERFORM public.assistant_build_day_scoped(club,due-1,'Invalid/Zone');
   RAISE EXCEPTION 'wrong zone accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
   PERFORM public.assistant_build_day_scoped(club,due+1,zone);
   RAISE EXCEPTION 'early report';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 PERFORM public.assistant_build_day(club,due-1);
 IF (SELECT report->>'timezone' FROM public.assistant_owner_support_days WHERE club_id=club AND business_day=due-1)
   IS DISTINCT FROM zone THEN RAISE EXCEPTION 'manual build failed'; END IF;
END $$;
SELECT 'PASS private grants, manual build and replay, wrong zone and early morning denied';
\endif
ROLLBACK;
