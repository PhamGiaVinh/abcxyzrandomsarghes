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
-- A follow-up may close with its parent or on the next day. The third
-- ticket is an independent request on the same chat.
SAVEPOINT followup_work;
DO $$
DECLARE a uuid; u uuid; hi timestamptz; d date; opened timestamptz; ticket uuid;
 prior uuid; link uuid; job jsonb; work jsonb; sample uuid:=gen_random_uuid();
BEGIN
 SELECT c.id,c.owner_id,((now() AT TIME ZONE s.timezone)::date+time '06:00') AT TIME ZONE s.timezone,
   (now() AT TIME ZONE s.timezone)::date-1 INTO STRICT a,u,hi,d
 FROM public.clubs c JOIN public.club_settings s ON s.club_id=c.id;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,created_at,confirmed_at,revoked_at)
 VALUES(a,u,881,990,hi-interval '40 hours',hi-interval '39 hours',hi-interval '1 hour') RETURNING id INTO link;
 FOR i IN 1..4 LOOP
   opened:=hi-(32-5*i)*interval '1 hour';
   INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,message_id,queued_at,finished_at)
   VALUES('881:'||i,a,990,'vi','[]',true,'accepted',2*i,opened,opened);
   INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,message_id,queued_at,finished_at,offer_key,support_outcome)
   VALUES('881:'||(i+10),a,990,'vi','[]',false,'accepted',2*i+1,opened,opened,'881:'||i,'waiting');
   INSERT INTO public.assistant_support_cases(club_id,bot_id,chat_id,offer_key,decision_key,opened_at,closed_at,state)
   VALUES(a,881,990,'881:'||i,'881:'||(i+10),opened,opened+interval '1 hour','closed') RETURNING id INTO ticket;
   INSERT INTO public.assistant_case_events(case_id,actor,action,happened_at) VALUES(ticket,u,'close',opened+interval '1 hour');
   IF i IN (2,4) THEN
     INSERT INTO public.assistant_case_followups(ticket,previous,binding,recorded_at)
       VALUES(ticket,prior,link,opened+interval '1 minute');
   END IF;
   prior:=ticket;
   SET LOCAL ROLE authenticated;
   IF NOT public.assistant_record_work(a,ticket,'faq',2,30,10,NULL,NULL)
     OR NOT public.assistant_record_work(a,ticket,'faq',2,30,10,NULL,NULL)
   THEN RAISE EXCEPTION 'work replay'; END IF;
   RESET ROLE;
 END LOOP;
 IF public.assistant_run_daily()<>1 THEN RAISE EXCEPTION 'expected work day'; END IF;
 SET LOCAL ROLE authenticated;
 work:=public.assistant_work_report(a,d,1,d-30,d-1);
 IF work->'savedSeconds' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'no baseline'; END IF;
 PERFORM public.assistant_owner_support(a,d-1);
 work:=public.assistant_owner_period(a,d,'from:'||(d-1)::text)->'effort';
 IF work->>'missingSample' IS DISTINCT FROM '4' OR work->'savedSeconds' IS DISTINCT FROM 'null'::jsonb
 THEN RAISE EXCEPTION 'period must withhold estimate without samples'; END IF;
 PERFORM public.assistant_record_work(a,sample,'faq',2,100,NULL,d-2,'vi');
 work:=public.assistant_work_report(a,d,1,d-30,d-1);
 IF work->>'savedSeconds' IS DISTINCT FROM '-20' OR jsonb_array_length(work->'cases')<>3
 OR (SELECT count(*) FROM jsonb_array_elements(work->'cases') c WHERE c ? 'previous' AND c->>'saved'='-40')<>2
 THEN RAISE EXCEPTION 'followup savings expected -20, got %',work->>'savedSeconds'; END IF;
 SET LOCAL ROLE service_role;
 job:=public.assistant_owner_claim(a,222);
 IF job->'effort' IS DISTINCT FROM '{"cases":3,"samples":1,"savedSeconds":-20,"followups":2,"bySource":{"ai":0,"staff":-20},"seconds":{"manual":100,"handling":90,"rework":30}}'::jsonb
 OR public.assistant_owner_claim(a,222) IS NOT NULL THEN RAISE EXCEPTION 'claim totals %',job->'effort'; END IF;
 RESET ROLE;
 IF NOT EXISTS(SELECT FROM public.assistant_delivery_effort WHERE attempt=(job->>'attempt')::uuid AND evidence=work)
 THEN RAISE EXCEPTION 'delivery mismatch'; END IF;
 SET LOCAL ROLE authenticated;
 -- A second sample inside the reporting period cannot change the period baseline.
 PERFORM public.assistant_record_work(a,gen_random_uuid(),'faq',2,800,NULL,d-1,'vi');
 work:=public.assistant_owner_period(a,d,'from:'||(d-1)::text)->'effort';
 IF (work @> '{"cases":4,"followups":2,"samples":1,"missingTime":0,"missingSample":0,"savedSeconds":40}'::jsonb) IS NOT TRUE
 OR work->>'from' IS DISTINCT FROM (d-31)::text OR work->>'until' IS DISTINCT FROM (d-2)::text
 OR jsonb_array_length(work->'days')<>2 OR work#>>'{days,0,savedSeconds}' IS DISTINCT FROM '60'
 OR work#>>'{days,1,savedSeconds}' IS DISTINCT FROM '-20'
 OR work IS DISTINCT FROM public.assistant_owner_period(a,d,'from:'||(d-1)::text)->'effort'
 THEN RAISE EXCEPTION 'period savings, unique reference or replay %',work; END IF;
 PERFORM public.assistant_record_work(a,gen_random_uuid(),'faq',2,101,NULL,d-3,'vi');
 work:=public.assistant_owner_period(a,d,'from:'||(d-1)::text)->'effort';
 IF (work->>'savedSeconds')::numeric IS DISTINCT FROM 41 OR work->>'samples' IS DISTINCT FROM '2'
 OR (work#>>'{days,1,savedSeconds}')::numeric IS DISTINCT FROM -19.5
 THEN RAISE EXCEPTION 'half seconds lost'; END IF;
 RESET ROLE;
 IF NOT EXISTS(SELECT FROM public.assistant_delivery_effort WHERE attempt=(job->>'attempt')::uuid AND evidence->>'savedSeconds'='-20')
 THEN RAISE EXCEPTION 'period modified receipt'; END IF;
END $$;
ROLLBACK TO followup_work;
SELECT 'PASS same-day and prior-day followups, independent request, missing sample, rework, claim and frozen evidence';
SAVEPOINT mixed_work;
DO $$
DECLARE a uuid; u uuid; d date; t timestamptz; ticket uuid; verified uuid; job jsonb;
BEGIN
 SELECT c.id,c.owner_id,(now() AT TIME ZONE s.timezone)::date-1,
   ((now() AT TIME ZONE s.timezone)::date-1+time '12:00') AT TIME ZONE s.timezone
 INTO STRICT a,u,d,t FROM public.clubs c JOIN public.club_settings s ON s.club_id=c.id;
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,message_id,queued_at,finished_at)
 VALUES('882:1',a,991,'vi','[{"id":"hours","version":1}]',false,'accepted',1,t,t),
       ('882:2',a,992,'vi','[]',true,'accepted',2,t,t);
 INSERT INTO public.assistant_feedback_events(event_key,kind,value,received_at) VALUES('882:1','resolution',1,t+interval '1 minute');
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,message_id,queued_at,finished_at,offer_key,support_outcome)
 VALUES('882:3',a,992,'vi','[]',false,'accepted',3,t,t,'882:2','waiting');
 INSERT INTO public.assistant_support_cases(club_id,bot_id,chat_id,offer_key,decision_key,opened_at,closed_at,state)
 VALUES(a,882,992,'882:2','882:3',t,t+interval '1 hour','closed') RETURNING id INTO ticket;
 INSERT INTO public.assistant_case_events(case_id,actor,action,happened_at) VALUES(ticket,u,'close',t+interval '1 hour');
 IF public.assistant_run_daily()<>1 THEN RAISE EXCEPTION 'mixed work day'; END IF;
 SELECT id INTO STRICT verified FROM public.assistant_verified_cases WHERE event_key='882:1';
 SET LOCAL ROLE authenticated;
 PERFORM public.assistant_record_work(a,verified,'faq',2,3,2,NULL,NULL);
 PERFORM public.assistant_record_work(a,ticket,'faq',2,112,10,NULL,NULL);
 PERFORM public.assistant_record_work(a,gen_random_uuid(),'faq',2,100,NULL,d-1,'vi');
 PERFORM public.assistant_record_work(a,gen_random_uuid(),'faq',2,101,NULL,d-1,'vi');
 SET LOCAL ROLE service_role;
 job:=public.assistant_owner_claim(a,222);
 IF job->'effort' IS DISTINCT FROM '{"cases":2,"samples":2,"savedSeconds":74,"seconds":{"manual":201,"handling":115,"rework":12},"bySource":{"ai":95.5,"staff":-21.5}}'::jsonb
 OR public.assistant_owner_claim(a,222) IS NOT NULL THEN RAISE EXCEPTION 'mixed work split %',job->'effort'; END IF;
 RESET ROLE;
 IF has_function_privilege('service_role','public.assistant_claim_before_food_margin(uuid,bigint)','EXECUTE')
 OR has_function_privilege('authenticated','public.assistant_claim_before_food_margin(uuid,bigint)','EXECUTE')
 OR has_function_privilege('anon','public.assistant_claim_before_food_margin(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'private split exposed'; END IF;
END $$;
ROLLBACK TO mixed_work;
SELECT 'PASS frozen Owner effort split AI +95.5 staff -21.5 total +74, private helper and single claim';
-- Frozen SLA test. A route or receipt at exactly 06:00 is outside this day.
DO $$
DECLARE a uuid; u uuid; hi timestamptz; opened timestamptz; ticket uuid; assignment_id bigint;
BEGIN
 SELECT c.id,c.owner_id,((now() AT TIME ZONE s.timezone)::date+time '06:00') AT TIME ZONE s.timezone
 INTO STRICT a,u,hi FROM public.clubs c JOIN public.club_settings s ON s.club_id=c.id;
 INSERT INTO public.assistant_sla_rules(club_id,dept,revision,effective_at,actor,zone,weekdays,opens,closes,minutes,enabled)
 VALUES(a,'cashier',1,hi-interval '2 days',u,'UTC',ARRAY[1,2,3,4,5,6,7],'00:00','00:00',60,true),
       (a,'cashier',2,hi-interval '10 minutes',u,'UTC',ARRAY[1,2,3,4,5,6,7],'00:00','00:00',360,true);
 FOR i IN 1..5 LOOP
   opened:=hi-CASE i WHEN 1 THEN interval '25 hours' WHEN 2 THEN interval '1 hour' ELSE interval '2 hours' END;
   INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,message_id,queued_at,finished_at)
   VALUES('422:'||i,a,900+i,'vi','[]',true,'accepted',i,opened,opened);
   INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,message_id,queued_at,finished_at,offer_key,support_outcome)
   VALUES('422:'||(i+10),a,900+i,'vi','[]',false,'accepted',i+10,opened,opened,'422:'||i,'waiting');
   INSERT INTO public.assistant_support_cases(club_id,bot_id,chat_id,offer_key,decision_key,opened_at)
   VALUES(a,422,900+i,'422:'||i,'422:'||(i+10),opened) RETURNING id INTO ticket;
   INSERT INTO public.assistant_sla_routes(case_id,dept,actor,routed_at)
   VALUES(ticket,'cashier',u,CASE WHEN i=3 THEN hi ELSE opened+interval '1 minute' END);
   IF i IN (1,2) THEN
     INSERT INTO public.assistant_case_events(case_id,actor,action,happened_at)
     VALUES(ticket,u,'take',opened+interval '2 minutes') RETURNING id INTO assignment_id;
     INSERT INTO public.assistant_case_categories(ticket,assignment,actor,category,recorded_at)
     VALUES(ticket,assignment_id,u,'complaint',opened+interval '3 minutes'),
           (ticket,assignment_id,u,'support',hi);
     INSERT INTO public.assistant_case_events(case_id,actor,action,happened_at)
     VALUES(ticket,u,'return',hi+interval '1 minute');
   END IF;
   IF i IN (4,5) THEN
     INSERT INTO public.assistant_staff_outbox(request_id,case_id,actor,queued_at,state,finished_at,message_id)
     VALUES(gen_random_uuid(),ticket,u,opened+interval '5 minutes','accepted',
       CASE WHEN i=4 THEN hi-interval '1 microsecond' ELSE hi END,500+i);
   END IF;
 END LOOP;
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,message_id,queued_at,finished_at)
 VALUES('422:20',a,920,'vi','[]',true,'accepted',20,hi-interval '1 minute',hi);
END $$;
-- Additional TEST day at the same cutoff, discarded before the V1 rehearsal.
SAVEPOINT tour_delivery;
UPDATE public.assistant_daily_optins SET digest_v2_enabled=true;
DO $$
DECLARE a uuid; u uuid; hi timestamptz; tour uuid:=gen_random_uuid(); guest uuid:=gen_random_uuid();
 binding uuid:=gen_random_uuid(); reg uuid:=gen_random_uuid(); till uuid:=gen_random_uuid(); price jsonb;
BEGIN
 SELECT c.id,c.owner_id,((now() AT TIME ZONE s.timezone)::date+time '06:00') AT TIME ZONE s.timezone
 INTO STRICT a,u,hi FROM public.clubs c JOIN public.club_settings s ON s.club_id=c.id;
 INSERT INTO auth.users(id) VALUES(guest);
 INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,live_status)
 VALUES(tour,a,'TEST start cohort',hi-interval '4 hours',100000,'playing');
 INSERT INTO public.assistant_links(id,club_id,actor,bot,chat,created_at,confirmed_at,revoked_at)
 VALUES(binding,a,guest,111,976,hi-interval '27 hours',hi-interval '26 hours',hi-interval '1 hour');
 price:='{"buy_in":100000,"rake":12000,"service_fee":5000,"platform_fee":0,"total_pay":117000}';
 INSERT INTO public.tournament_registrations(id,tournament_id,club_id,player_id,buy_in,total_pay,
   reference_code,status,created_at,committed_at,confirmed_at,cashier_paid_at,price_snapshot)
 VALUES(reg,tour,a,guest,100000,117000,'TESTPREV','confirmed',hi-interval '25 hours',hi-interval '25 hours',
   hi-interval '24 hours 58 minutes',hi-interval '24 hours 58 minutes',price);
 INSERT INTO public.assistant_registration_quotes(binding,tournament_id,request_id,terms,expires_at,registration_id,confirmed_at)
 VALUES(binding,tour,678,jsonb_build_object('price',price),hi-interval '24 hours 57 minutes',reg,hi-interval '24 hours 59 minutes');
 INSERT INTO public.cashier_till_shifts(id,club_id,opening_cash,opened_by,opened_at,closed_by,
   closed_at,counted_cash,expected_cash,variance_cash)
 VALUES(till,a,0,u,hi-interval '26 hours',u,hi-interval '1 hour',117000,117000,0);
 INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,registration_id,shift_id,
   direction,method,purpose,amount,applied_amount,actor_id,idempotency_key,created_at)
 VALUES(a,tour,reg,till,'in','cash','buyin',117000,117000,u,'TESTPREV',hi-interval '24 hours 58 minutes');
END $$;
SELECT public.assistant_run_daily();
DO $$
DECLARE a uuid; job jsonb;
BEGIN
 SELECT club_id INTO STRICT a FROM public.assistant_owner_support_days WHERE digest_v2 IS NOT NULL;
 IF EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) actor WHERE
    has_function_privilege(actor,'public.assistant_claim_before_delivery_scope(uuid,bigint)','EXECUTE')
 OR has_function_privilege(actor,'public.assistant_authorize_before_delivery_scope(uuid,bigint,uuid,bigint,bigint,date,integer)','EXECUTE')
 OR has_function_privilege(actor,'public.assistant_owner_authorize(uuid,bigint,uuid,bigint,bigint,date,integer)','EXECUTE')
    IS DISTINCT FROM (actor='service_role')) THEN RAISE EXCEPTION 'delivery scope grants'; END IF;
 BEGIN
   UPDATE public.assistant_daily_optins SET digest_v2_enabled=false WHERE club_id=a;
   SET LOCAL ROLE service_role;
   job:=public.assistant_owner_claim(a,222);
   IF job IS NULL OR job ? 'tourCohort' THEN RAISE EXCEPTION 'disabled V2 coverage'; END IF;
   IF NOT public.assistant_owner_authorize(a,222,(job->>'attempt')::uuid,111,87,
     (job->>'day')::date,(job->>'revision')::int) THEN RAISE EXCEPTION 'V1 delivery incorrectly suppressed'; END IF;
   RAISE SQLSTATE 'Z0061';
 EXCEPTION WHEN SQLSTATE 'Z0061' THEN NULL; END;
 SET LOCAL ROLE service_role;
 job:=public.assistant_owner_claim(a,222);
 IF job->'tourCohort' IS DISTINCT FROM '{"guests":1,"registrations":1,"attended":0}'::jsonb
 OR job->>'botOrders' IS DISTINCT FROM '0' OR public.assistant_owner_claim(a,222) IS NOT NULL
 THEN RAISE EXCEPTION 'previous-day booking or duplicate delivery, cohort %, daily %',job->'tourCohort',job->'botOrders'; END IF;
 IF NOT public.assistant_owner_authorize(a,222,(job->>'attempt')::uuid,111,87,
   (job->>'day')::date,(job->>'revision')::int) THEN RAISE EXCEPTION 'enabled V2 delivery suppressed'; END IF;
 RESET ROLE;
 UPDATE public.assistant_daily_optins SET digest_v2_enabled=false WHERE club_id=a;
 SET LOCAL ROLE service_role;
 IF public.assistant_owner_authorize(a,222,(job->>'attempt')::uuid,111,87,
   (job->>'day')::date,(job->>'revision')::int) IS DISTINCT FROM false
 THEN RAISE EXCEPTION 'expected V2 stop between claim and authorization'; END IF;
 IF NOT public.assistant_owner_finish(a,222,(job->>'attempt')::uuid,NULL)
    OR public.assistant_owner_claim(a,222) IS NOT NULL THEN RAISE EXCEPTION 'stopped send replay'; END IF;
 RESET ROLE;
 IF NOT EXISTS(SELECT FROM public.assistant_owner_deliveries WHERE attempt=(job->>'attempt')::uuid
   AND state='unknown' AND includes_digest_v2 IS TRUE AND message_id IS NULL AND finished_at IS NOT NULL)
 THEN RAISE EXCEPTION 'missing stopped receipt'; END IF;
END $$;
ROLLBACK TO tour_delivery;
SELECT 'PASS previous-day booking, distinct daily orders, disabled V2 after snapshot and before send, V1 fallback, single claim';
SELECT public.assistant_run_daily();
DO $$
DECLARE a uuid; job jsonb; snap jsonb; d date; viewer uuid;
BEGIN
 SELECT club_id,report,business_day INTO STRICT a,snap,d FROM public.assistant_owner_support_days;
 SELECT owner_id INTO STRICT viewer FROM public.clubs WHERE id=a;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',viewer::text,true);
 IF public.assistant_support_version(a,d,1) IS DISTINCT FROM snap THEN RAISE EXCEPTION 'owner version mismatch'; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM jsonb_each(snap->'openCategories') v WHERE v.value->>'kind'='complaint')<>2
   OR jsonb_array_length(snap#>'{sources,assigned}')<>2 THEN RAISE EXCEPTION 'complaints at cutoff'; END IF;
 PERFORM set_config('fixture.backlog',jsonb_build_object('club',a,'viewer',viewer,'report',snap)::text,true);
 IF jsonb_array_length(snap->'reminderDelivery') IS DISTINCT FROM 10
 OR has_function_privilege('service_role','public.assistant_claim_before_sla_cutoff(uuid,bigint)','EXECUTE')
 OR has_function_privilege('service_role','public.assistant_claim_before_reminders(uuid,bigint)','EXECUTE')
 OR has_function_privilege('authenticated','public.assistant_owner_claim(uuid,bigint)','EXECUTE')
 OR has_function_privilege('anon','public.assistant_owner_claim(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'snapshot or grants'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_owner_claim(a,333) IS NOT NULL THEN RAISE EXCEPTION 'wrong bot'; END IF;
 job:=public.assistant_owner_claim(a,222);
 IF job->'foodRevenue' IS DISTINCT FROM '{"bot":0,"assisted":0,"breakdown":{
    "bot":{"sales":0,"reversals":0,"priorPeriodReversals":0,"orders":{"paid":0,"cancelled":0,"prior":0}},
    "assisted":{"sales":0,"reversals":0,"priorPeriodReversals":0,"orders":{"paid":0,"cancelled":0,"prior":0}}}}'::jsonb
 OR job ?| ARRAY['foodSales','assistedFoodSales','tourCohort']
 THEN RAISE EXCEPTION 'missing frozen food totals or exposed sources'; END IF;
 IF job->>'supportAccepted' IS DISTINCT FROM '4' OR job->>'contacts' IS DISTINCT FROM '5'
 OR job ? 'telegramServed' OR job ? 'privateLookups' OR strpos(job::text,'422:')>0
 OR jsonb_array_length(snap->'supportAccepted') IS DISTINCT FROM 4
 OR EXISTS (SELECT FROM jsonb_array_elements_text(snap->'supportAccepted') k
   WHERE k NOT IN ('422:12','422:13','422:14','422:15'))
 OR has_function_privilege('service_role','public.assistant_claim_before_support_accepted(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'support accepted peers, cutoff, grants or source leak'; END IF;
 IF job->'slaAtClose' IS DISTINCT FROM '{"cashier":{"late":2,"within":1,"unrated":0,"replied":1},
    "support":{"late":0,"within":0,"unrated":1,"replied":0}}'::jsonb
 OR job->'slaAtClose' IS DISTINCT FROM snap#>'{slaAtClose,counts}'
 OR jsonb_array_length(snap#>'{slaAtClose,cases}') IS DISTINCT FROM 5
 OR EXISTS(SELECT FROM jsonb_array_elements(snap#>'{slaAtClose,cases}') x
    WHERE (x->>'dept'='cashier' AND x->>'revision' IS DISTINCT FROM '1') OR strpos(job::text,x->>'id')>0)
 THEN RAISE EXCEPTION 'SLA at cutoff %',job->'slaAtClose'; END IF;
 IF job->'reminderDelivery' IS DISTINCT FROM '{"accepted":1,"suppressed":2,"unknown":3,"pending":4}'::jsonb
 OR job->>'day' IS DISTINCT FROM d::text OR job->>'revision' IS DISTINCT FROM '1'
 OR job->>'chat' IS DISTINCT FROM '87' OR public.assistant_owner_claim(a,222) IS NOT NULL
 OR EXISTS(SELECT FROM jsonb_array_elements(snap->'reminderDelivery') r WHERE strpos(job::text,r->>'id')>0)
 THEN RAISE EXCEPTION 'wrong aggregate, source leak or replay'; END IF;
END $$;
SELECT 'TEST_BACKLOG='||current_setting('fixture.backlog');
ROLLBACK;
SELECT 'PASS frozen owner totals, SLA rules, carryover, exact cutoff, protected source keys, subscription, wrong bot and replay';
