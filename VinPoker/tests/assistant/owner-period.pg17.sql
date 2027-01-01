\i tests/assistant/owner-http.pg17.sql
\i supabase/pending-migrations/20270129000082_assistant_support_corrections.sql
\i supabase/pending-migrations/20270129000120_assistant_owner_period.sql
\i supabase/pending-migrations/20270129000073_assistant_work_measurement.sql
\i supabase/pending-migrations/20270129000074_assistant_verified_cases.sql
\i supabase/pending-migrations/20270129000090_assistant_case_followups.sql
\i supabase/pending-migrations/20270129000129_assistant_queue_digest.sql
\i supabase/pending-migrations/20270129000133_assistant_staff_request_roots.sql
\i supabase/pending-migrations/20270129000134_assistant_queue_request_counts.sql
\i supabase/pending-migrations/20270129000137_assistant_intake_outcomes.sql
\i supabase/pending-migrations/20270129000138_assistant_intake_digest.sql
\i supabase/pending-migrations/20270129000139_assistant_period_intake.sql
-- Only the case marker from 040 is needed without the journey stack.
ALTER TABLE public.assistant_support_cases ADD COLUMN closed_for_relink boolean NOT NULL DEFAULT false
 CHECK (NOT closed_for_relink OR state='closed');
\i supabase/pending-migrations/20270129000140_assistant_staff_reopen_window.sql
\i supabase/pending-migrations/20270129000141_assistant_staff_reopen_digest.sql
\i supabase/pending-migrations/20270129000142_assistant_period_reopen.sql
\i supabase/pending-migrations/20270129000154_assistant_owner_range.sql
\i supabase/pending-migrations/20270130000006_assistant_intake_handoffs.sql
\i supabase/pending-migrations/20270130000007_assistant_empty_intake.sql
\i supabase/pending-migrations/20270130000015_assistant_lookup_receipts.sql
\i supabase/pending-migrations/20270130000016_assistant_telegram_served.sql
\i supabase/pending-migrations/20270130000020_assistant_period_served.sql
\i supabase/pending-migrations/20270129000071_assistant_cost_controls.sql
\i supabase/pending-migrations/20270129000116_assistant_model_cost_snapshot.sql
\i supabase/pending-migrations/20270129000124_assistant_digest_model_costs.sql
\i supabase/pending-migrations/20270129000095_assistant_owner_effort.sql
\i supabase/pending-migrations/20270130000011_assistant_effort_samples.sql
\i supabase/pending-migrations/20270130000055_assistant_owner_food_revenue.sql
\i supabase/pending-migrations/20270130000060_assistant_followup_effort.sql
\i supabase/pending-migrations/20270130000061_assistant_food_reversals.sql
\i supabase/pending-migrations/20270130000062_assistant_period_food.sql
\i supabase/pending-migrations/20270130000063_assistant_period_effort.sql
\i supabase/pending-migrations/20270130000064_assistant_period_costs.sql
\i supabase/pending-migrations/20270129000072_assistant_cost_report.sql
\i supabase/pending-migrations/20270130000008_assistant_metered_usage.sql
\i supabase/pending-migrations/20270130000009_assistant_intake_usage.sql
\i supabase/pending-migrations/20270130000010_assistant_direct_turns.sql
\i supabase/pending-migrations/20270130000059_assistant_chat_day.sql
\i supabase/pending-migrations/20270130000065_assistant_period_intake_costs.sql
\i supabase/pending-migrations/20270130000093_assistant_period_orders.sql
SELECT set_config('fixture.before_peers',replace(pg_get_functiondef('public.assistant_period_before_food(uuid,date,text)'::regprocedure),chr(13),''),false) IS NOT NULL;
\i supabase/pending-migrations/20270130000097_assistant_period_peers.sql
DO $$ BEGIN
 IF EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) actor
   WHERE has_function_privilege(actor,'public.assistant_period_before_food(uuid,date,text)','EXECUTE')
   OR has_function_privilege(actor,'public.assistant_period_before_orders(uuid,date,text)','EXECUTE')
   OR has_function_privilege(actor,'public.assistant_owner_period(uuid,date,text)','EXECUTE') IS DISTINCT FROM (actor='authenticated'))
 THEN RAISE EXCEPTION 'period order grants'; END IF;
END $$;
-- Inject frozen daily evidence after collection in this disposable database only.
-- The production collection trigger has its own coverage in followup.pg17.sql.
CREATE FUNCTION pg_temp.period_sample() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE root_id uuid:='82000000-0000-4000-8000-000000000001';
BEGIN
 IF NEW.business_day='2024-05-02' THEN
   NEW.report:=jsonb_set(NEW.report,'{modelCosts,calls}',(SELECT report#>'{modelCosts,calls}'
     FROM public.assistant_owner_support_days WHERE club_id=NEW.club_id AND business_day='2024-05-01' AND revision=1));
 ELSIF NEW.business_day='2024-05-03' THEN
   NEW.report:=NEW.report-'modelCosts';
 END IF;
 -- Frozen receipt on Tuesday, reversed on Wednesday. Revision one has
 -- an inconsistent payment. Thursday repeats the reversal.
 DECLARE empty_group jsonb:='{"review":[],"sources":[],"sales":0,"reversals":0,"priorPeriodReversals":0,"afterCancellations":0}';
   item jsonb:='{"order":"83000000-0000-4000-8000-000000000001","payment":"83000000-0000-4000-8000-000000000002","sale":true,"amount":15000,"cancel":null}';
 BEGIN
   NEW.report:=NEW.report||jsonb_build_object('foodSales',empty_group,'assistedFoodSales',empty_group);
   IF NEW.business_day='2024-04-30' THEN
     IF NEW.revision=1 THEN item:=item||jsonb_build_object('payment',gen_random_uuid()); END IF;
     NEW.report:=jsonb_set(NEW.report,'{foodSales}',empty_group||jsonb_build_object(
       'sources',jsonb_build_array(item),'sales',15000,'afterCancellations',15000));
   ELSIF NEW.business_day IN ('2024-05-01','2024-05-02') THEN
     item:=item||jsonb_build_object('sale',false,'cancel',gen_random_uuid());
     NEW.report:=jsonb_set(NEW.report,'{foodSales}',empty_group||jsonb_build_object(
       'sources',jsonb_build_array(item),'reversals',15000,'priorPeriodReversals',15000,'afterCancellations',-15000));
   ELSE
     IF NEW.business_day='2024-05-03' THEN NEW.report:=NEW.report-'foodSales'; END IF;
   END IF;
 END;
 IF NEW.business_day='2024-04-30' AND NEW.revision=2 THEN
   NEW.report:=NEW.report||jsonb_build_object('staffReopen7',jsonb_build_object(
     'eligible',jsonb_build_array(root_id),'reopened',jsonb_build_object(root_id,gen_random_uuid()),
     'unobserved',jsonb_build_array(gen_random_uuid())));
 ELSIF NEW.business_day='2024-05-01' THEN
   NEW.report:=jsonb_set(NEW.report,'{staffReopen7,eligible}',jsonb_build_array(gen_random_uuid(),gen_random_uuid()));
 ELSIF NEW.business_day='2024-05-02' THEN
   NEW.report:=jsonb_set(NEW.report,'{staffReopen7,unobserved}',jsonb_build_array(root_id));
 ELSIF NEW.business_day='2024-05-03' THEN
   NEW.report:=NEW.report-'staffReopen7';
 END IF;
 IF NEW.business_day='2024-04-30' THEN
   DECLARE k text:=(SELECT jsonb_object_keys(NEW.report->'intakeUsage') LIMIT 1);
   BEGIN
    NEW.report:=jsonb_set(NEW.report,'{chatDay,turns}','1');
    NEW.report:=NEW.report||jsonb_build_object('directTurns',jsonb_build_object('998:99',jsonb_build_object(
      'case',k,'parent','998:1','request',gen_random_uuid(),'day',NEW.business_day,
      'state',CASE WHEN NEW.revision=1 THEN 'pending' ELSE 'used' END,
      'micros',CASE WHEN NEW.revision>1 THEN '11' END)));
   END;
 END IF;
 IF NEW.business_day BETWEEN '2024-07-01' AND '2024-07-04' THEN
   NEW.report:=NEW.report||jsonb_build_object(
     'registrations',jsonb_build_object('bot',CASE WHEN NEW.business_day='2024-07-01'
       THEN '["83000000-0000-4000-8000-000000000011","83000000-0000-4000-8000-000000000012"]'::jsonb ELSE '[]'::jsonb END),
     'bookings',CASE WHEN NEW.business_day='2024-07-01'
       THEN '{"rooms":{"83000000-0000-4000-8000-000000000021":3},"rides":[]}'::jsonb
       ELSE '{"rooms":{},"rides":["83000000-0000-4000-8000-000000000031"]}'::jsonb END,
     'food',CASE WHEN NEW.business_day='2024-07-02'
       THEN '{"created":["83000000-0000-4000-8000-000000000041"]}'::jsonb
       WHEN NEW.business_day='2024-07-04' THEN '{"created":[null]}'::jsonb
       ELSE '{"created":[]}'::jsonb END);
   IF NEW.club_id='92000000-0000-4000-8000-000000000002' THEN
     NEW.report:=NEW.report||'{"registrations":{"bot":[],"created":[],"paid":[],"movements":[],"players":[],"reentries":[]},
       "bookings":{"rooms":{},"rides":[],"review":[],"journeys":{}},
       "food":{"created":[],"paid":[],"shipped":[],"cancelled":[]}}'::jsonb;
     RETURN NEW;
   END IF;
   -- Complete the day-level receipt contract, including a later correction.
   IF NEW.business_day='2024-07-01' AND NEW.revision=2 THEN
     NEW.report:=jsonb_set(NEW.report,'{registrations,bot}',
       (NEW.report#>'{registrations,bot}')||'["83000000-0000-4000-8000-000000000013"]'::jsonb);
   END IF;
   NEW.report:=jsonb_set(NEW.report,'{registrations}',NEW.report->'registrations'||jsonb_build_object(
     'created',NEW.report#>'{registrations,bot}', 'paid','[]'::jsonb, 'movements','[]'::jsonb,
     'players',CASE WHEN NEW.business_day='2024-07-01' THEN '["83000000-0000-4000-8000-000000000011"]'::jsonb ELSE '[]'::jsonb END,
     'reentries',CASE WHEN NEW.business_day='2024-07-01' THEN (NEW.report#>'{registrations,bot}')-0 ELSE '[]'::jsonb END));
   NEW.report:=jsonb_set(NEW.report,'{bookings}',NEW.report->'bookings'||jsonb_build_object(
     'review','[]'::jsonb,'journeys',jsonb_build_object(CASE WHEN NEW.business_day='2024-07-01'
       THEN '83000000-0000-4000-8000-000000000021' ELSE '83000000-0000-4000-8000-000000000031' END,
       '83000000-0000-4000-8000-000000000051')));
   NEW.report:=jsonb_set(NEW.report,'{food}',NEW.report->'food'||jsonb_build_object(
     'paid','[]'::jsonb,'shipped','[]'::jsonb,'cancelled',CASE WHEN NEW.business_day='2024-07-02'
       THEN NEW.report#>'{food,created}' ELSE '[]'::jsonb END));
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER z_period_sample BEFORE INSERT ON public.assistant_owner_support_days
 FOR EACH ROW EXECUTE FUNCTION pg_temp.period_sample();
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; d date:='2024-05-01';
 z text:='Asia/Ho_Chi_Minh'; r jsonb; lo timestamptz:=(d+time '06:00') AT TIME ZONE z;
BEGIN
 UPDATE public.club_settings SET timezone=z WHERE club_id=a;
 INSERT INTO public.assistant_model_calls(request_id,club_id,dept,model,business_day,reserved,actual,settled_at)
 VALUES(gen_random_uuid(),a,'concierge','test-a',d-2,10,12,now()),
       (gen_random_uuid(),a,'concierge','test-a',d-1,25,NULL,NULL),
       (gen_random_uuid(),a,'staff','test-a',d,30,0,now()),
       (gen_random_uuid(),a,'concierge','test-b',d,18,NULL,NULL);
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,queued_at,finished_at,message_id)
 SELECT '998:'||n,a,CASE WHEN n=1 THEN 52 ELSE 51 END,'vi','[{"id":"hours","version":1}]',false,
 'accepted',lo-n*interval '1 day',lo-n*interval '1 day'+interval '2 seconds',n+100
 FROM generate_series(0,2) n;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES(a,'91000000-0000-4000-8000-000000000002',111,51,lo-interval '3 days');
 INSERT INTO public.assistant_lookup_receipts(club_id,binding,bot,update_id,message_id,kind,recorded_at)
 SELECT a,id,bot,n,n,k,lo-offset_days*interval '1 day' FROM public.assistant_links
 JOIN (VALUES (81,901,'ticket',2),(81,902,'ticket',0),(51,903,'food',2)) v(peer,n,k,offset_days)
 ON chat=peer WHERE club_id=a;
 INSERT INTO public.assistant_request_intake(event_key) VALUES('998:0'),('998:1'),('998:2');
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN PERFORM public.assistant_owner_period(a,d,'from:2024-04-30'); RAISE EXCEPTION 'nonowner custom';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.assistant_owner_period(a,d,'week'); RAISE EXCEPTION 'nonowner';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 FOR i IN 1..4 LOOP
   PERFORM public.assistant_owner_support(a,date '2024-06-30'+i);
 END LOOP;
 FOREACH z IN ARRAY ARRAY['week','month','from:2024-07-01'] LOOP
   r:=public.assistant_owner_period(a,date '2024-07-02',z);
   IF r->'orderDays' IS DISTINCT FROM '[
     {"day":"2024-07-01","revision":1,"registrations":2,"rooms":1,"rides":0,"meals":0},
     {"day":"2024-07-02","revision":1,"registrations":0,"rooms":0,"rides":1,"meals":1}]'::jsonb
   THEN RAISE EXCEPTION 'missing pinned service counts for %',z; END IF;
 END LOOP;
 PERFORM set_config('fixture.period_orders',r::text,false);
 r:=public.assistant_owner_period(a,date '2024-07-03','week');
 IF r ? 'orderDays' OR r#>'{metrics,rides}' IS DISTINCT FROM 'null'::jsonb OR r#>>'{metrics,rooms}' IS DISTINCT FROM '1'
 THEN RAISE EXCEPTION 'repeated ride counted twice'; END IF;
 r:=public.assistant_owner_period(a,date '2024-07-04','from:2024-07-04');
 IF r ? 'orderDays' OR r#>'{metrics,meals}' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'null order counted'; END IF;
 BEGIN PERFORM public.assistant_owner_period(a,d,'year'); RAISE EXCEPTION 'invalid period';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 FOREACH z IN ARRAY ARRAY['from:2024-05-02','from:2024-02-30','from:2024-4-30','from:2023-05-01','from:infinity'] LOOP
   BEGIN PERFORM public.assistant_owner_period(a,d,z); RAISE EXCEPTION 'accepted invalid start %',z;
   EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 END LOOP;
 r:=public.assistant_owner_period(a,d,'from:2023-05-02');
 IF jsonb_array_length(r->'sources') IS DISTINCT FROM 366 OR r->'metrics' IS DISTINCT FROM 'null'::jsonb
 OR r ? 'staffReopen7' OR r ? 'intake' THEN RAISE EXCEPTION 'range limit or gaps'; END IF;
 PERFORM public.assistant_owner_support(a,d-2);
 PERFORM public.assistant_owner_support(a,d);
 r:=public.assistant_owner_period(a,d,'week');
 IF r ? 'served' OR r ? 'staffReopen7' OR r->'metrics' IS DISTINCT FROM 'null'::jsonb OR r#>'{sources,1,revision}' IS DISTINCT FROM 'null'::jsonb
 THEN RAISE EXCEPTION 'missing day treated as zero'; END IF;
 PERFORM public.assistant_owner_support(a,d-1);
 r:=public.assistant_owner_period(a,d,'week');
 IF r->'staffReopen7' IS DISTINCT FROM '{"eligible":2,"reopened":0,"unobserved":0}'::jsonb THEN RAISE EXCEPTION 'missing weekly observation'; END IF;
 IF r ? 'foodRevenue' THEN RAISE EXCEPTION 'mismatched payment in original revision'; END IF;
 IF r#>>'{intake,open}' IS DISTINCT FROM '3' THEN RAISE EXCEPTION 'missing weekly intake'; END IF;
 IF (r->'intakeCosts' @> '{"cases":3,"chatDays":3,"turns":1,"pending":1,"micros":null,"without":null,"verified":0}'::jsonb) IS NOT TRUE
 THEN RAISE EXCEPTION 'pending period costs %',r->'intakeCosts'; END IF;
 RESET ROLE;
 IF (r->'modelCosts' @> '{"currency":"USD","unit":"micros","calls":4,"settled":2,"actual":"12","held":"43","overruns":1}'::jsonb) IS NOT TRUE
 THEN RAISE EXCEPTION 'weekly model costs before correction %',r->'modelCosts'; END IF;
 -- Late evidence enters only the corrected revision of Tuesday.
 UPDATE public.assistant_model_calls SET actual=20,settled_at=now() WHERE club_id=a AND business_day=d-1;
 INSERT INTO public.assistant_feedback_events VALUES('998:1','resolution',1,lo-interval '23 hours');
 INSERT INTO public.assistant_lookup_receipts(club_id,binding,bot,update_id,message_id,kind,recorded_at)
 SELECT a,id,bot,904,904,'journey',lo-interval '23 hours' FROM public.assistant_links WHERE club_id=a AND chat=51;
 SET LOCAL ROLE authenticated;
 IF public.assistant_owner_period(a,d,'week')->'served' IS DISTINCT FROM
 '{"total":3,"supportOnly":1,"lookupOnly":1,"both":1,"days":2,"ticket":2,"food":1,"journey":0}'::jsonb
 THEN RAISE EXCEPTION 'weekly accounts or late evidence'; END IF;
 IF public.assistant_owner_period(a,d-1,'from:2024-04-30') ? 'served' THEN RAISE EXCEPTION 'missing receipts'; END IF;
 IF public.assistant_owner_period(a,d,'week')->'modelCosts' IS DISTINCT FROM r->'modelCosts'
 THEN RAISE EXCEPTION 'late settlement changed frozen costs'; END IF;
 PERFORM public.assistant_correct_support_day(a,d-1,1,gen_random_uuid(),'source_fix');
 r:=public.assistant_owner_period(a,d,'week');
 IF (r->'intakeCosts' @> '{"cases":3,"chatDays":3,"turns":1,"pending":0,"micros":"11","without":2,"verified":1,"verifiedMicros":"11"}'::jsonb) IS NOT TRUE
 OR (public.assistant_owner_period(a,d,'month')->'intakeCosts' @> '{"cases":1,"chatDays":1,"turns":0,"micros":"0","without":1}'::jsonb) IS NOT TRUE
 THEN RAISE EXCEPTION 'corrected case cost or month %',r->'intakeCosts'; END IF;
 IF (r->'effort' @> '{"cases":1,"ai":1,"samples":0,"missingTime":1,"savedSeconds":null,"days":[{"day":"2024-04-30","revision":2}]}'::jsonb) IS NOT TRUE
 OR (public.assistant_owner_period(a,d,'month')->'effort' @> '{"cases":0,"days":[],"savedSeconds":null}'::jsonb) IS NOT TRUE
 THEN RAISE EXCEPTION 'period AI work after late feedback or empty month %',r->'effort'; END IF;
 IF (r->'modelCosts' @> '{"calls":4,"settled":3,"actual":"32","held":"18","overruns":1,"groups":[
   {"dept":"concierge","model":"test-a","calls":2,"settled":2,"actual":"32","held":"0","overruns":1,"days":["2024-04-29","2024-04-30"]},
   {"dept":"concierge","model":"test-b","calls":1,"settled":0,"actual":null,"held":"18","overruns":0},
   {"dept":"staff","model":"test-a","calls":1,"settled":1,"actual":"0","held":"0","overruns":0}]}'::jsonb) IS NOT TRUE
 OR jsonb_array_length(r#>'{modelCosts,groups}')<>3 OR (r->'modelCosts')::text LIKE '%request%'
 OR (public.assistant_owner_period(a,d,'month')->'modelCosts' @> '{"calls":2,"settled":1,"actual":"0","held":"18","overruns":0}'::jsonb) IS NOT TRUE
 THEN RAISE EXCEPTION 'period cost grouping or month cutoff'; END IF;
 IF r#>'{foodRevenue,bot}' IS DISTINCT FROM '{"sales":15000,"reversals":15000,"priorPeriodReversals":0,"afterCancellations":0}'::jsonb
 OR public.assistant_owner_period(a,d,'month')#>'{foodRevenue,bot}' IS DISTINCT FROM
 '{"sales":0,"reversals":15000,"priorPeriodReversals":15000,"afterCancellations":-15000}'::jsonb
 THEN RAISE EXCEPTION 'week vs month cancellation or revision'; END IF;
 IF r->>'from' IS DISTINCT FROM '2024-04-29' OR r#>>'{sources,1,revision}' IS DISTINCT FROM '2'
 OR r#>>'{metrics,contacts}' IS DISTINCT FROM '2' OR r#>>'{metrics,answers}' IS DISTINCT FROM '3'
 OR r#>'{metrics,rooms}' IS DISTINCT FROM 'null'::jsonb OR r#>>'{metrics,opened}' IS DISTINCT FROM '0'
 OR r->'intake' IS DISTINCT FROM '{"total":3,"verified":1,"staff":0,"open":2,"unknown":0}'::jsonb
 OR r->'staffReopen7' IS DISTINCT FROM '{"eligible":3,"reopened":1,"unobserved":1}'::jsonb
 OR r->'served' IS DISTINCT FROM '{"total":3,"supportOnly":1,"lookupOnly":1,"both":1,"days":3,"ticket":2,"food":1,"journey":1}'::jsonb
 OR r::text LIKE '%82000000-%' OR r::text LIKE '%998:%'
 THEN RAISE EXCEPTION 'week %',r; END IF;
 IF public.assistant_owner_period(a,d,'from:2024-04-29') IS DISTINCT FROM r||'{"period":"range"}'::jsonb
 THEN RAISE EXCEPTION 'weekly and custom totals diverged'; END IF;
 r:=public.assistant_owner_period(a,d,'from:2024-04-30');
 IF r->>'from' IS DISTINCT FROM '2024-04-30' OR r->>'until' IS DISTINCT FROM '2024-05-01'
 OR r#>>'{metrics,contacts}' IS DISTINCT FROM '2' OR r#>>'{metrics,answers}' IS DISTINCT FROM '2'
 OR r->'sources' IS DISTINCT FROM '[{"day":"2024-04-30","revision":2},{"day":"2024-05-01","revision":1}]'::jsonb
 OR r->'intake' IS DISTINCT FROM '{"total":2,"verified":1,"staff":0,"open":1,"unknown":0}'::jsonb
 THEN RAISE EXCEPTION 'cross-month range'; END IF;
 -- Peer 51 used both channels on different days. The corrected lookup belongs to revision 2.
 IF jsonb_array_length(r->'servedSources') IS DISTINCT FROM 3 OR
   (r->'servedSources' @> '[
    {"support":{"day":"2024-04-30","revision":2,"kind":"answers","position":1}},
    {"support":{"day":"2024-05-01","revision":1,"kind":"answers","position":1},
     "lookup":{"day":"2024-04-30","revision":2,"kind":"journey","position":1}},
    {"lookup":{"day":"2024-05-01","revision":1,"kind":"ticket","position":1}}
   ]'::jsonb) IS DISTINCT FROM true OR
   (SELECT sum(jsonb_array_length(jsonb_path_query_array(x,'$.*'))) FROM jsonb_array_elements(r->'servedSources') x)<>4
   OR (r->'servedSources')::text ~ '(chat|actor|binding|998:|[a-f0-9]{8}-)'
 THEN RAISE EXCEPTION 'unexpected peer sources %',r->'servedSources'; END IF;
 r:=public.assistant_owner_period(a,d,'month');
 IF r->>'from' IS DISTINCT FROM '2024-05-01' OR r#>>'{metrics,contacts}' IS DISTINCT FROM '1'
 OR r#>>'{intake,total}' IS DISTINCT FROM '1' OR r#>>'{intake,open}' IS DISTINCT FROM '1'
 OR r->'served' IS DISTINCT FROM '{"total":2,"supportOnly":1,"lookupOnly":1,"both":0,"days":1,"ticket":1,"food":0,"journey":0}'::jsonb
 OR jsonb_array_length(r->'sources') IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'month'; END IF;
 RESET ROLE;
 IF has_function_privilege('authenticated','public.assistant_period_before_costs(uuid,date,text)','EXECUTE')
 OR has_function_privilege('authenticated','public.assistant_period_before_effort(uuid,date,text)','EXECUTE')
 OR has_function_privilege('service_role','public.assistant_owner_period(uuid,date,text)','EXECUTE')
 OR has_function_privilege('authenticated','public.assistant_period_before_intake_costs(uuid,date,text)','EXECUTE')
 OR has_function_privilege('anon','public.assistant_owner_period(uuid,date,text)','EXECUTE')
 OR has_function_privilege('authenticated','public.assistant_period_before_served(uuid,date,text)','EXECUTE')
 OR has_function_privilege('authenticated','public.assistant_period_before_reopen(uuid,date,text)','EXECUTE')
 OR has_function_privilege('authenticated','public.assistant_period_before_intake(uuid,date,text)','EXECUTE')
 THEN RAISE EXCEPTION 'old reader grant'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM public.assistant_owner_support(a,d+1);
 IF public.assistant_owner_period(a,d+1,'month')->'intake' IS DISTINCT FROM r->'intake'
 THEN RAISE EXCEPTION 'empty day changed intake'; END IF;
 IF public.assistant_owner_period(a,d+1,'week') ? 'staffReopen7'
 OR public.assistant_owner_period(a,d+1,'month')#>>'{staffReopen7,unobserved}' IS DISTINCT FROM '1'
 THEN RAISE EXCEPTION 'cross-day root collision or month boundary'; END IF;
 RESET ROLE;
 BEGIN
   -- Simulate a late source correction that now puts Wednesday's already
   -- counted request inside Thursday. Do not change either frozen report.
   UPDATE public.assistant_replies SET queued_at=queued_at+interval '1 day',
     finished_at=finished_at+interval '1 day' WHERE event_key='998:0';
   SET LOCAL ROLE authenticated;
   PERFORM public.assistant_correct_support_day(a,d+1,1,gen_random_uuid(),'source_fix');
   r:=public.assistant_owner_period(a,d+1,'month');
   IF r ? 'served' OR r ? 'servedSources' OR r ? 'intake' OR r#>>'{metrics,answers}' IS DISTINCT FROM '2'
     OR r#>>'{sources,1,revision}' IS DISTINCT FROM '2'
   THEN RAISE EXCEPTION 'source repeated across days'; END IF;
   RAISE EXCEPTION 'undo simulated correction' USING ERRCODE='P0501';
 EXCEPTION WHEN SQLSTATE 'P0501' THEN NULL; END;
 SET LOCAL ROLE authenticated;
 r:=public.assistant_owner_support(a,date '2024-06-01');
 IF public.assistant_owner_period(a,date '2024-06-01','month')->'intake'
 IS DISTINCT FROM '{"total":0,"verified":0,"staff":0,"open":0,"unknown":0}'::jsonb
 THEN RAISE EXCEPTION 'empty month'; END IF;
 RESET ROLE;
 IF (public.assistant_queue_counts(r) @> '{"intakeTotal":0,"intakeOpen":0,"intakeVerified":0,"intakeStaff":0,"intakeUnknown":0}') IS NOT TRUE
 OR public.assistant_queue_counts(r-'activity') ? 'intakeTotal'
 OR public.assistant_queue_counts(r-'verifiedCases') ? 'intakeTotal'
 OR public.assistant_queue_counts(r-'staffRequestRoots') ? 'intakeTotal'
 OR public.assistant_queue_counts(r#-'{activity,decisions}') ? 'intakeTotal'
 OR public.assistant_queue_counts(r||'{"standaloneCases":{}}') ? 'intakeTotal'
 OR public.assistant_queue_counts(jsonb_set(r,'{activity,unconfirmed}','["998:42"]')) ? 'intakeTotal'
 THEN RAISE EXCEPTION 'empty and incomplete daily evidence conflated'; END IF;
 SET LOCAL ROLE authenticated;
 IF public.assistant_owner_period(a,d+1,'week') ? 'foodRevenue'
 THEN RAISE EXCEPTION 'duplicate cancellation'; END IF;
 IF public.assistant_owner_period(a,d+1,'month') ? 'modelCosts' THEN RAISE EXCEPTION 'duplicate model request'; END IF;
 RESET ROLE;
 -- An untracked answer is not evidence for a zero.
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,queued_at,finished_at,message_id)
 VALUES('998:3',a,51,'vi','[{"id":"hours","version":1}]',false,'accepted',lo+interval '2 days',lo+interval '49 hours',121);
 SET LOCAL ROLE authenticated;
 r:=public.assistant_owner_support(a,d+2);
 RESET ROLE;
 IF public.assistant_queue_counts(r) ? 'intakeTotal' THEN RAISE EXCEPTION 'untracked daily reply counted as zero'; END IF;
 SET LOCAL ROLE authenticated;
 r:=public.assistant_owner_period(a,d+2,'month');
 IF r ? 'staffReopen7' OR r ? 'intake' OR r#>>'{metrics,answers}' IS DISTINCT FROM '2' THEN RAISE EXCEPTION 'unknown day'; END IF;
 RESET ROLE;
 SET LOCAL ROLE authenticated;
 IF public.assistant_owner_period(a,d+2,'from:2024-05-03') ? 'foodRevenue'
 THEN RAISE EXCEPTION 'missing legacy group'; END IF;
 IF public.assistant_owner_period(a,d+2,'from:2024-05-03') ? 'modelCosts' THEN RAISE EXCEPTION 'missing model evidence'; END IF;
 RESET ROLE;
 UPDATE public.club_settings SET timezone='Asia/Kathmandu' WHERE club_id=a;
 SET LOCAL ROLE authenticated;
 PERFORM public.assistant_owner_support(a,d+3);
 IF public.assistant_owner_period(a,d+3,'month')->'metrics' IS DISTINCT FROM 'null'::jsonb
 THEN RAISE EXCEPTION 'incompatible windows'; END IF;
 IF public.assistant_owner_period(a,d+3,'from:2024-05-03')->'metrics' IS DISTINCT FROM 'null'::jsonb
 THEN RAISE EXCEPTION 'custom period mixed timezones'; END IF;
END $$;
SELECT 'PASS period scope, missing days, repeated account, month boundary, latest revision and timezone drift';
SELECT 'TEST_ORDERS='||current_setting('fixture.period_orders');
\i supabase/pending-migrations/ROLLBACK_20270130000097_assistant_period_peers.sql
DO $$ BEGIN
 IF replace(pg_get_functiondef('public.assistant_period_before_food(uuid,date,text)'::regprocedure),chr(13),'')
   IS DISTINCT FROM current_setting('fixture.before_peers') OR
   has_function_privilege('authenticated','public.assistant_period_before_food(uuid,date,text)','EXECUTE')
 THEN RAISE EXCEPTION 'peer reader rollback drift'; END IF;
END $$;
SELECT 'PASS representative sources across two days, corrected receipt, withheld duplicate, private reader and rollback';
\if :{?period_http}
\i supabase/pending-migrations/20270130000097_assistant_period_peers.sql
-- The shared FAQ fixture starts with one owner for both clubs.
UPDATE public.clubs SET owner_id='91000000-0000-4000-8000-000000000002'
 WHERE id='92000000-0000-4000-8000-000000000002';
INSERT INTO public.club_settings(club_id,timezone) VALUES
 ('92000000-0000-4000-8000-000000000002','Asia/Ho_Chi_Minh')
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
SET ROLE authenticated;
SET request.jwt.claim.sub='91000000-0000-4000-8000-000000000002';
DO $$ BEGIN
 FOR i IN 1..2 LOOP
   PERFORM public.assistant_owner_support('92000000-0000-4000-8000-000000000002',date '2024-06-30'+i);
 END LOOP;
END $$;
SET request.jwt.claim.sub='91000000-0000-4000-8000-000000000001';
DO $$ BEGIN
 PERFORM public.assistant_correct_support_day('92000000-0000-4000-8000-000000000001','2024-07-01',1,gen_random_uuid(),'source_fix');
END $$;
RESET ROLE;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub',
   nullif(current_setting('request.jwt.claim.sub',true),''))::uuid
$$;
\else
\i supabase/pending-migrations/ROLLBACK_20270130000093_assistant_period_orders.sql
DO $$ BEGIN
 IF to_regprocedure('public.assistant_period_before_orders(uuid,date,text)') IS NOT NULL
   OR NOT has_function_privilege('authenticated','public.assistant_owner_period(uuid,date,text)','EXECUTE')
 THEN RAISE EXCEPTION 'period orders rollback'; END IF;
END $$;
SELECT 'PASS service counts on pinned revisions, duplicates across days, missing keys, owner grants and rollback';
\i supabase/pending-migrations/ROLLBACK_20270130000065_assistant_period_intake_costs.sql
\i supabase/pending-migrations/ROLLBACK_20270130000064_assistant_period_costs.sql
\i supabase/pending-migrations/ROLLBACK_20270130000063_assistant_period_effort.sql
\i supabase/pending-migrations/ROLLBACK_20270130000062_assistant_period_food.sql
\i supabase/pending-migrations/ROLLBACK_20270130000061_assistant_food_reversals.sql
\i supabase/pending-migrations/ROLLBACK_20270130000060_assistant_followup_effort.sql
\i supabase/pending-migrations/ROLLBACK_20270130000055_assistant_owner_food_revenue.sql
\i supabase/pending-migrations/ROLLBACK_20270130000020_assistant_period_served.sql
\endif
