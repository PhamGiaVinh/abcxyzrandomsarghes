\i tests/assistant/owner.pg17.sql
\i supabase/pending-migrations/20270129000073_assistant_work_measurement.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; d date:=current_date-4;
 ticket uuid; sample uuid:=gen_random_uuid(); r jsonb;
BEGIN
 SELECT id INTO STRICT ticket FROM public.assistant_support_cases WHERE decision_key='411:2';
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN PERFORM public.assistant_record_work(a,ticket,'faq',2,60,40,NULL,NULL);
 RAISE EXCEPTION 'unauthorized'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 IF NOT public.assistant_record_work(a,ticket,'faq',2,60,40,NULL,NULL) THEN RAISE EXCEPTION 'record'; END IF;
 IF public.assistant_record_work(a,ticket,'faq',2,60,0,NULL,NULL) THEN RAISE EXCEPTION 'overwrite'; END IF;
 PERFORM public.assistant_record_work(a,gen_random_uuid(),'faq',2,1000,NULL,d-2,'en');
 PERFORM public.assistant_record_work(a,gen_random_uuid(),'room',2,1000,NULL,d-2,'vi');
 PERFORM public.assistant_record_work(a,gen_random_uuid(),'faq',1,1000,NULL,d-2,'vi');
 PERFORM public.assistant_record_work(a,gen_random_uuid(),'faq',2,1000,NULL,d-8,'vi');
 r:=public.assistant_work_report(a,d,1,d-7,d-1);
 IF r->'savedSeconds' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'missing reference'; END IF;
 PERFORM public.assistant_record_work(a,sample,'faq',2,60,NULL,d-7,'vi');
 PERFORM public.assistant_record_work(a,sample,'faq',2,60,NULL,d-7,'vi');
 PERFORM public.assistant_record_work(a,gen_random_uuid(),'faq',2,91,NULL,d-1,'vi');
 r:=public.assistant_work_report(a,d,1,d-7,d-1);
 IF (r->>'savedSeconds')::numeric IS DISTINCT FROM -24.5 OR r#>>'{cases,0,n}' IS DISTINCT FROM '2'
 OR NOT (r#>'{cases,0,samples}' ? sample::text) THEN RAISE EXCEPTION 'median mismatch %',r; END IF;
 BEGIN PERFORM public.assistant_work_report(a,d,1,d-7,d);
 RAISE EXCEPTION 'period overlap'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;
SELECT 'PASS scoped median, missing evidence, negative savings, rework, sample replay and period';
\i supabase/pending-migrations/20270129000074_assistant_verified_cases.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; d date:=current_date-2;
 t timestamptz:=(d+time '06:00') AT TIME ZONE 'Asia/Ho_Chi_Minh'; r jsonb; v uuid;
BEGIN
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,queued_at,finished_at,message_id)
 SELECT '987:'||n,a,CASE WHEN n IN (2,3) THEN 100 ELSE 100+n END,'vi',
 '[{"id":"hours","version":1}]',false,'accepted',t,t+interval '1 second',n FROM generate_series(1,6) n;
 INSERT INTO public.assistant_feedback_events SELECT '987:'||n,'resolution',1,t+interval '1 minute' FROM generate_series(1,4) n;
 INSERT INTO public.assistant_support_cases(club_id,bot_id,chat_id,offer_key,decision_key,opened_at)
 VALUES(a,987,104,'987:5','987:6',t+interval '2 minutes');
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 r:=public.assistant_owner_support(a,d);
 SELECT key::uuid INTO STRICT v FROM jsonb_each_text(r->'verifiedCases');
 IF r#>>ARRAY['verifiedCases',v::text] IS DISTINCT FROM '987:1' THEN RAISE EXCEPTION 'overlapping or handed off'; END IF;
 IF public.assistant_work_report(a,d,1,d-9,d-3)->'savedSeconds' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'assumed zero'; END IF;
 PERFORM public.assistant_record_work(a,v,'faq',2,0,5,NULL,NULL);
 r:=public.assistant_work_report(a,d,1,d-9,d-3);
 IF (r->>'savedSeconds')::numeric IS DISTINCT FROM 70.5 THEN RAISE EXCEPTION 'effort %',r; END IF;
END $$;
SELECT 'PASS confirmed case, overlapping resolutions and handoff excluded, explicit effort and rework';

\i supabase/pending-migrations/20270129000071_assistant_cost_controls.sql
\i supabase/pending-migrations/20270129000116_assistant_model_cost_snapshot.sql
\i supabase/pending-migrations/20270129000117_assistant_link_case_costs.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; d date:=current_date-4;
 ticket uuid; r jsonb; original jsonb; call_id uuid:='5c463257-6552-850b-bdb8-7cfed315a797';
BEGIN
 SELECT id INTO STRICT ticket FROM public.assistant_support_cases WHERE club_id=a AND offer_key='411:1';
 SELECT report INTO STRICT original FROM public.assistant_owner_support_days
 WHERE club_id=a AND business_day=d AND revision=1;
 INSERT INTO public.assistant_model_calls(request_id,club_id,dept,model,business_day,reserved,actual,started_at,settled_at)
 VALUES(call_id,a,'concierge','local',d,250,100,(original->>'start')::timestamptz,(original->>'start')::timestamptz);
 INSERT INTO public.assistant_owner_support_days(club_id,business_day,revision,report)
 VALUES(a,d,2,original||'{"revision":2}') RETURNING report INTO r;
 IF r#>'{modelCosts,links}' IS DISTINCT FROM jsonb_build_object(call_id,
    jsonb_build_object('caseId',ticket,'event','411:1')) OR original ? 'modelCosts'
 THEN RAISE EXCEPTION 'staff cost attribution'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 r:=public.assistant_work_report(a,d,2,d-7,d-1);
 IF NOT EXISTS(SELECT FROM jsonb_array_elements(r->'cases') item
    WHERE item->>'id'=ticket::text AND (item->>'saved')::numeric=-24.5)
 OR (EXISTS(SELECT FROM jsonb_array_elements(r->'cases') item WHERE item->>'saved' IS NULL)
    AND r->>'savedSeconds' IS NOT NULL)
 THEN RAISE EXCEPTION 'mismatched work cohort'; END IF;
END $$;
SELECT 'PASS same closed staff case for model charge, effort and original offer';
