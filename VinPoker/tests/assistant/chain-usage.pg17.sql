-- Synthetic receipts in the disposable chain only. No Telegram or model calls.
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000007'; u uuid:='91000000-0000-4000-8000-000000000007';
 zone_name text; due date; snap jsonb; q jsonb; fn text; permitted text; actor text;
 first_id uuid:='e16dddd878218028b8b86275af2817c5'; next_id uuid:='ec19781912b38129b24afd1343dae662';
 source_doc jsonb:='[{"id":"switch-air","version":1}]';
BEGIN
 IF current_database()<>'vp_ai_00' OR current_user<>'postgres' OR inet_server_port()<>56483
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
 OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
 THEN RAISE EXCEPTION 'disposable chain only'; END IF;
 FOR fn,permitted IN SELECT * FROM (VALUES
   ('assistant_reserve_model(uuid,text,text,uuid,bigint,bigint,bigint)','service_role'),
   ('assistant_settle_model(uuid,uuid,bigint,bigint,bigint)','service_role'),
   ('assistant_queue_reply(uuid,text,bigint,text,jsonb,boolean,bigint,bigint)','service_role'),
   ('assistant_cost_report(uuid,date)','authenticated'),
   ('assistant_cost_report_before_usage(uuid,date)','none'),
   ('assistant_queue_counts(jsonb)','none'),('assistant_queue_before_turns(jsonb)','none'),
   ('assistant_queue_before_usage(jsonb)','none'),('assistant_snapshot_direct_turns()','none'),
   ('assistant_snapshot_intake_usage()','none'),('assistant_link_direct_turn()','none')
 ) grants(signature,allowed) LOOP
   FOREACH actor IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
     IF has_function_privilege(actor,'public.'||fn,'EXECUTE') IS DISTINCT FROM (actor=permitted)
     OR has_table_privilege(actor,'public.assistant_direct_turns','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     THEN RAISE EXCEPTION 'unexpected grants for % %',actor,fn; END IF;
   END LOOP;
 END LOOP;
 IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.assistant_direct_turns'::regclass)
 THEN RAISE EXCEPTION 'missing turn RLS'; END IF;
 SELECT name INTO STRICT zone_name FROM pg_timezone_names WHERE name LIKE 'Etc/GMT%'
 AND extract(hour FROM statement_timestamp() AT TIME ZONE name) BETWEEN 8 AND 18 LIMIT 1;
 due:=(statement_timestamp() AT TIME ZONE zone_name)::date-1;
 INSERT INTO auth.users(id) VALUES(u);
 INSERT INTO public.clubs(id,owner_id,name,region,status) VALUES(a,u,'AI TEST usage','HCM','approved');
 INSERT INTO public.club_settings(club_id,timezone) VALUES(a,zone_name)
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at) VALUES(a,u,717,87,now()-interval '1 hour');
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM public.assistant_daily_schedule(a,true);
 PERFORM public.assistant_budget(a,'club',0,100);
 PERFORM public.assistant_budget(a,'concierge',0,100);
 RESET ROLE;
 SET LOCAL ROLE service_role;
 PERFORM public.assistant_owner_subscribe(a,727,87,true,1001);
 PERFORM public.assistant_reserve_model(a,'concierge','fixture',first_id,20,1000,2000);
 PERFORM public.assistant_settle_model(a,first_id,10,6,2);
 PERFORM public.assistant_queue_reply(a,'717:1001',702,'en',source_doc,false,true);
 RESET ROLE;
 UPDATE public.assistant_replies SET state='accepted',claimed_at=clock_timestamp(),finished_at=clock_timestamp(),
   message_id=111,attempt=gen_random_uuid() WHERE event_key='717:1001';
 SET LOCAL ROLE service_role;
 PERFORM public.assistant_reserve_model(a,'concierge','fixture',next_id,20,1000,2000);
 PERFORM public.assistant_settle_model(a,next_id,7,3,2);
 PERFORM public.assistant_queue_reply(a,'717:3000',702,'en',source_doc,false,111,151);
 RESET ROLE;
 UPDATE public.assistant_replies SET state='accepted',claimed_at=clock_timestamp(),finished_at=clock_timestamp(),
   message_id=153,attempt=gen_random_uuid() WHERE event_key='717:3000';
 UPDATE public.assistant_replies SET queued_at=queued_at-interval '24 hours',claimed_at=claimed_at-interval '24 hours',
   finished_at=finished_at-interval '24 hours' WHERE club_id=a;
 UPDATE public.assistant_model_calls SET business_day=due,started_at=started_at-interval '24 hours',
   settled_at=settled_at-interval '24 hours' WHERE club_id=a;
 PERFORM public.assistant_run_daily();
 SET LOCAL ROLE authenticated;
 snap:=public.assistant_owner_support(a,due);
 RESET ROLE;
 q:=public.assistant_queue_counts(snap);
 IF (q @> '{"intakeTotal":1,"intakeUsage":{"cases":1,"micros":"10"},
    "directTurns":{"turns":1,"threads":1,"pending":0,"micros":"7"}}') IS NOT TRUE
 OR snap#>>'{directTurns,717:3000,parent}' IS DISTINCT FROM '717:1001'
 THEN RAISE EXCEPTION 'usage mismatch %',q; END IF;
END $$;
SELECT 'PASS 008-010 permissions, two metered replies, one request, one direct turn';
