-- Verify final grants after every wrapper has been installed.
DO $$
DECLARE fn text; permitted text; role_name text;
BEGIN
 FOR fn,permitted IN SELECT * FROM (VALUES
   ('assistant_owner_claim(uuid,bigint)','service_role'),
   ('assistant_room_night_orders(uuid,uuid)','authenticated'),
   ('assistant_verify_room_night(uuid,uuid,uuid,text)','authenticated'),
   ('assistant_claim_before_nights(uuid,bigint)','none'),
   ('assistant_snapshot_room_nights()','none'),
   ('assistant_snapshot_room_allotment()','none'),
   ('assistant_snapshot_staff_food()','none'),
   ('assistant_my_staff_food(uuid,uuid,uuid,uuid)','authenticated'),
   ('assistant_private_authorize(uuid,bigint,uuid,bigint,text)','service_role'),
   ('assistant_private_stop(uuid,uuid)','authenticated'),
   ('assistant_private_approve_reaction(uuid,uuid)','authenticated'),
   ('assistant_private_react(uuid,bigint,bigint,bigint,uuid,bigint)','service_role'),
   ('assistant_private_claim_before_reaction(uuid,uuid,bigint)','none'),
   ('assistant_private_response(uuid,bigint,bigint,bigint,bigint)','service_role'),
   ('assistant_record_private_interaction(uuid,bigint,bigint,bigint,bigint,uuid,bigint)','none'),
   ('assistant_private_summary(uuid,uuid)','authenticated'),
   ('assistant_private_summary_before_stop(uuid,uuid)','none'),
   ('assistant_private_authorize_before_stop(uuid,bigint,uuid,bigint,text)','none'),
   ('assistant_claim_before_food_work(uuid,bigint)','none'),
   ('assistant_food_work(jsonb)','none')
 ) AS expected(signature,allowed) LOOP
   FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
     IF has_function_privilege(role_name,'public.'||fn,'EXECUTE') IS DISTINCT FROM (role_name=permitted)
     THEN RAISE EXCEPTION 'unexpected grant for % on %',role_name,fn; END IF;
   END LOOP;
 END LOOP;
 IF NOT EXISTS(SELECT FROM pg_class WHERE oid='public.assistant_private_stops'::regclass AND relrowsecurity)
 THEN RAISE EXCEPTION 'stop audit RLS missing'; END IF;
END $$;
SELECT 'PASS final Owner and campaign grants, internal helpers and stop audit RLS';
-- Exercise the complete installed stack with distinct owners and a single opt-in.
INSERT INTO auth.users(id) VALUES ('91000000-0000-4000-8000-000000000001'),('91000000-0000-4000-8000-000000000002');
INSERT INTO public.clubs(id,owner_id,name,region,status) VALUES
 ('92000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001','AI TEST A','HCM','approved'),
 ('92000000-0000-4000-8000-000000000002','91000000-0000-4000-8000-000000000002','AI TEST B','HCM','approved');
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; u uuid:='91000000-0000-4000-8000-000000000001';
 zone_name text;
BEGIN
 IF (SELECT count(*) FROM cron.job)<>2 OR EXISTS (
   SELECT FROM cron.job WHERE schedule<>'*/5 * * * *' OR NOT active OR username<>current_user OR database<>current_database())
 THEN RAISE EXCEPTION 'job mismatch'; END IF;
 SELECT name INTO STRICT zone_name FROM pg_timezone_names WHERE name LIKE 'Etc/GMT%'
 AND extract(hour FROM statement_timestamp() AT TIME ZONE name) BETWEEN 8 AND 18 LIMIT 1;
 INSERT INTO public.club_settings(club_id,timezone) SELECT id,zone_name FROM public.clubs
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at) VALUES(a,u,111,81,now()-interval '1 hour');
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM public.assistant_daily_schedule(a,true);
 RESET ROLE;
 SET LOCAL ROLE service_role;
 PERFORM public.assistant_owner_subscribe(a,222,81,true,1001);
 RESET ROLE;
END $$;
\if :{?vp_disposable_cron}
\i tests/assistant/cron-arrivals.pg17.sql
\else
-- An actual check-in during the current operating day does not establish
-- an overnight stay. Simulate a clock in a club past 08:00, before 19:00.
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; u uuid:='91000000-0000-4000-8000-000000000001';
 s uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); start_time timestamptz; zone_name text;
 link uuid; listed jsonb;
BEGIN
 SELECT timezone INTO STRICT zone_name FROM public.club_settings WHERE club_id=a;
 start_time:=((statement_timestamp() AT TIME ZONE zone_name)::date+time '06:00') AT TIME ZONE zone_name;
 SELECT id INTO STRICT link FROM public.assistant_links WHERE club_id=a AND actor=u;
 INSERT INTO public.assistant_inventory(id,club_id,resource,kind,label,starts_at,capacity,reserved,price)
 VALUES(s,a,s,'room','TEST',start_time,1,1,100);
 INSERT INTO public.assistant_journeys(binding,request_id,slots,quote,expires_at,result)
 VALUES(link,801,ARRAY[s],'{}',start_time,jsonb_build_object('orders',jsonb_build_array(jsonb_build_object(
   'id',o,'resource',s,'kind','room','status','CONFIRMED','slots',jsonb_build_array(
   jsonb_build_object('id',s,'start',extract(epoch FROM start_time)))))));
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM public.assistant_verify_usage(a,s,o,start_time,'CHECKIN');
 listed:=public.assistant_room_night_orders(a,s);
 IF listed#>>'{0,ready}' IS DISTINCT FROM 'false'
 OR (listed#>>'{0,after}')::timestamptz IS DISTINCT FROM start_time+interval '24 hours'
 THEN RAISE EXCEPTION 'night cutoff'; END IF;
 BEGIN PERFORM public.assistant_verify_room_night(a,s,o,'EARLY'); RAISE EXCEPTION 'early night';
 EXCEPTION WHEN no_data_found THEN NULL; END;
 RESET ROLE;
 IF EXISTS(SELECT FROM public.assistant_room_nights WHERE order_id=o) THEN RAISE EXCEPTION 'early insert'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS check-in alone cannot attest a night before the next local 06:00';
-- Execute precisely the stored commands, without pg_cron or external dispatch.
SELECT command FROM cron.job ORDER BY jobid
\gexec
SELECT command FROM cron.job ORDER BY jobid
\gexec
SELECT command FROM cron.job ORDER BY jobid
\gexec
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; snap jsonb; job_data jsonb; due date;
BEGIN
 IF (SELECT count(*) FROM public.assistant_owner_support_days)<>1 THEN RAISE EXCEPTION 'daily snapshot count'; END IF;
 SELECT report,business_day INTO STRICT snap,due FROM public.assistant_owner_support_days WHERE club_id=a;
 IF due IS DISTINCT FROM (SELECT (statement_timestamp() AT TIME ZONE timezone)::date-1
   FROM public.club_settings WHERE club_id=a) THEN RAISE EXCEPTION 'wrong operating day'; END IF;
 IF snap#>'{registrations,seatCheck,states}' IS DISTINCT FROM '{}'::jsonb OR
    snap#>'{serviceUsage,orders}' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'missing snapshots'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN PERFORM public.assistant_owner_support(a,due); RAISE EXCEPTION 'other owner read';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 SET LOCAL ROLE service_role;
 job_data:=public.assistant_owner_claim(a,222);
 IF (job_data->'queue' @> '{"intakeTotal":0,"intakeVerified":0,"intakeStaff":0,"intakeOpen":0,"intakeUnknown":0}') IS NOT TRUE
 OR job_data->>'contacts' IS DISTINCT FROM '0' THEN RAISE EXCEPTION 'empty Telegram day not delivered'; END IF;
 IF job_data IS NULL OR job_data->>'day' IS DISTINCT FROM due::text OR job_data#>>'{seatCheck,waiting}' IS DISTINCT FROM '0'
 OR snap->'privateFollowup' IS DISTINCT FROM '[]'::jsonb
 OR job_data->'privateFollowup' IS DISTINCT FROM '[]'::jsonb
 OR snap->'roomNightsUsed' IS DISTINCT FROM '[]'::jsonb
 OR job_data->'roomNightsUsed' IS DISTINCT FROM '0'::jsonb
 OR job_data->'foodWork' IS DISTINCT FROM '{"open":0,"paidOpen":0}'::jsonb
 OR job_data#>>'{serviceUsage,rooms}' IS DISTINCT FROM '0' OR public.assistant_owner_claim(a,222) IS NOT NULL
 THEN RAISE EXCEPTION 'unexpected delivery %',job_data; END IF;
END $$;
SELECT 'PASS three simulated ticks, daily snapshot, no cross-club access, one owner delivery claim';
\endif
\i tests/assistant/staff-food.pg17.sql
