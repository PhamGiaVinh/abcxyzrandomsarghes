-- Run after the local transport has produced an accepted reminder.
BEGIN;
DO $$
DECLARE a uuid; u uuid; zone_name text; m public.assistant_reminders;
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR inet_server_addr()<>'127.0.0.1'::inet
 OR inet_server_port()<>56483 THEN RAISE EXCEPTION 'local fixture only'; END IF;
 SELECT id,owner_id INTO STRICT a,u FROM public.clubs;
 SELECT name INTO STRICT zone_name FROM pg_timezone_names WHERE name LIKE 'Etc/GMT%'
 AND extract(hour FROM statement_timestamp() AT TIME ZONE name) BETWEEN 9 AND 17 LIMIT 1;
 INSERT INTO public.club_settings(club_id,timezone) VALUES(a,zone_name)
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES(a,u,111,87,now()-interval '1 hour');
 SELECT * INTO STRICT m FROM public.assistant_reminders WHERE state='accepted';
 UPDATE public.assistant_reminders SET claimed_at=now()-interval '24 hours',
   authorized_at=now()-interval '24 hours',finished_at=now()-interval '24 hours'
 WHERE state='accepted';
 INSERT INTO public.assistant_reminders(binding,registration,command,sent_at,starts_at,locale,
   enabled,state,claimed_at,finished_at)
 SELECT m.binding,m.registration,92000000+n,now()-interval '25 hours',m.starts_at,'vi',true,
   CASE WHEN n<=2 THEN 'suppressed' ELSE 'unknown' END,now()-interval '24 hours',
   CASE WHEN n<=5 THEN now()-interval '24 hours' ELSE now() END
 FROM generate_series(1,9) n;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 IF NOT public.assistant_daily_schedule(a,true) THEN RAISE EXCEPTION 'owner schedule'; END IF;
 SET LOCAL ROLE service_role;
 IF NOT public.assistant_owner_subscribe(a,222,87,true,101,111,ceil(extract(epoch FROM clock_timestamp()))::bigint)
 THEN RAISE EXCEPTION 'owner subscription'; END IF;
END $$;
RESET ROLE;
SELECT public.assistant_run_daily();
DO $$
DECLARE a uuid; job jsonb; snap jsonb; d date;
BEGIN
 SELECT club_id,report,business_day INTO STRICT a,snap,d FROM public.assistant_owner_support_days;
 IF jsonb_array_length(snap->'reminderDelivery') IS DISTINCT FROM 10
 OR has_function_privilege('service_role','public.assistant_claim_before_reminders(uuid,bigint)','EXECUTE')
 OR has_function_privilege('authenticated','public.assistant_owner_claim(uuid,bigint)','EXECUTE')
 OR has_function_privilege('anon','public.assistant_owner_claim(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'snapshot or grants'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_owner_claim(a,333) IS NOT NULL THEN RAISE EXCEPTION 'wrong bot'; END IF;
 job:=public.assistant_owner_claim(a,222);
 IF job->'reminderDelivery' IS DISTINCT FROM '{"accepted":1,"suppressed":2,"unknown":3,"pending":4}'::jsonb
 OR job->>'day' IS DISTINCT FROM d::text OR job->>'revision' IS DISTINCT FROM '1'
 OR job->>'chat' IS DISTINCT FROM '87' OR public.assistant_owner_claim(a,222) IS NOT NULL
 OR EXISTS(SELECT FROM jsonb_array_elements(snap->'reminderDelivery') r WHERE strpos(job::text,r->>'id')>0)
 THEN RAISE EXCEPTION 'wrong aggregate, source leak or replay'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS frozen owner totals, protected source keys, subscription, wrong bot and replay';
