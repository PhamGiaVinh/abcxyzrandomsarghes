\i tests/assistant/cancellation-digest.pg17.sql
\i supabase/pending-migrations/20270129000012_assistant_customer.sql
\i supabase/pending-migrations/20270129000084_assistant_marketing_choices.sql
\i supabase/pending-migrations/20270129000144_assistant_customer_activity.sql
\i supabase/pending-migrations/20270129000145_assistant_case_categories.sql
\i supabase/pending-migrations/20270129000158_assistant_verified_checkins.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; b uuid:='92000000-0000-4000-8000-000000000002';
 u uuid:='91000000-0000-4000-8000-000000000001'; agent uuid:='91000000-0000-4000-8000-000000000002';
 link uuid; ticket_id uuid; rev text; r jsonb; first_day date;
BEGIN
 SELECT id INTO STRICT link FROM public.assistant_links WHERE club_id=a AND actor=u AND bot=111;
 SELECT business_day-7 INTO STRICT first_day FROM public.assistant_owner_support_days WHERE club_id=a AND revision=4;
 IF has_function_privilege('authenticated','public.assistant_basic_customer(uuid,uuid)','EXECUTE')
 OR has_function_privilege('service_role','public.assistant_share_activity(uuid,uuid,uuid,text)','EXECUTE')
 OR has_table_privilege('authenticated','public.assistant_activity_grants','SELECT')
 THEN RAISE EXCEPTION 'unexpected direct grant'; END IF;
 INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,status)
 VALUES('93000000-0000-4000-8000-000000000055',b,'Test B',now(),100,'scheduled');
 INSERT INTO public.tournament_entries(tournament_id,player_id,entry_no,source,status,checked_in_at)
 VALUES('93000000-0000-4000-8000-000000000055',u,1,'online','seated',now()-interval '100 days'),
 ('93000000-0000-4000-8000-000000000001',u,4,'online','busted',
 ((first_day+1)+time '05:59:59') AT TIME ZONE 'Asia/Ho_Chi_Minh');
 -- Neither a cancelled visit nor a registration from another tournament
 -- may shift the first verified day or suppress the seven-day return.
 INSERT INTO public.tournament_entries(tournament_id,player_id,entry_no,source,status,checked_in_at)
 VALUES('93000000-0000-4000-8000-000000000001',u,5,'online','cancelled',now()-interval '130 days');
 INSERT INTO public.tournament_entries(tournament_id,player_id,entry_no,source,status,checked_in_at,registration_id)
 SELECT '93000000-0000-4000-8000-000000000001',u,6,'online','seated',now()-interval '120 days',id
 FROM public.tournament_registrations WHERE reference_code='SEAT-TEST-1';
 IF NOT FOUND THEN RAISE EXCEPTION 'missing foreign tournament fixture'; END IF;
 IF has_function_privilege('anon','public.assistant_verified_checkins(uuid)','EXECUTE')
 OR has_function_privilege('authenticated','public.assistant_verified_checkins(uuid)','EXECUTE')
 OR has_function_privilege('service_role','public.assistant_verified_checkins(uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'exposed check-in sources'; END IF;
 DECLARE old_report jsonb; revised jsonb; lo timestamptz;
   t uuid:='93000000-0000-4000-8000-000000000001';
   p30 uuid:=gen_random_uuid(); p90 uuid:=gen_random_uuid();
   start30 uuid:=gen_random_uuid(); start90 uuid:=gen_random_uuid(); repeat90 uuid:=gen_random_uuid();
 BEGIN
   SELECT report INTO STRICT old_report FROM public.assistant_owner_support_days WHERE club_id=a AND revision=4;
   lo:=(old_report->>'start')::timestamptz;
   INSERT INTO public.tournament_entries(id,tournament_id,player_id,entry_no,source,status,checked_in_at)
   VALUES(start30,t,p30,1,'online','finished',lo-interval '30 days'),
     (gen_random_uuid(),t,p30,2,'online','cancelled',lo-interval '3 days'),
     (gen_random_uuid(),t,p30,3,'online','seated',lo+interval '1 day'),
     (start90,t,p90,1,'manual','busted',lo-interval '90 days'),
     (repeat90,t,p90,2,'manual','finished',lo-interval '1 hour'),
     (gen_random_uuid(),t,p90,3,'manual','finished','-infinity');
   INSERT INTO public.tournament_entries(tournament_id,player_id,entry_no,source,status,checked_in_at,registration_id)
   SELECT t,p30,4,'online','seated',lo-interval '1 day',id FROM public.tournament_registrations WHERE reference_code='TEST2';
   IF NOT FOUND THEN RAISE EXCEPTION 'missing wrong-player fixture'; END IF;
   INSERT INTO public.assistant_owner_support_days(club_id,business_day,revision,report)
   VALUES(a,first_day+7,5,old_report||'{"revision":5}'::jsonb) RETURNING report INTO revised;
   IF revised->'entryCheckins' IS DISTINCT FROM old_report->'entryCheckins'
   OR revised#>'{returns,7}' IS DISTINCT FROM old_report#>'{returns,7}'
   OR jsonb_array_length(revised#>'{returns,7}') IS DISTINCT FROM 1
   OR revised#>>'{returns,7,0,repeat}' IS NULL
   OR revised#>'{returns,30}' IS DISTINCT FROM jsonb_build_array(jsonb_build_object('first','entry:'||start30,'repeat',NULL))
   OR revised#>'{returns,90}' IS DISTINCT FROM jsonb_build_array(jsonb_build_object('first','entry:'||start90,'repeat','entry:'||repeat90))
   OR (SELECT report FROM public.assistant_owner_support_days WHERE club_id=a AND revision=4) IS DISTINCT FROM old_report
   THEN RAISE EXCEPTION 'check-in cohort or historical evidence drift'; END IF;
 END;
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff)
 VALUES('111:771',a,81,'ja','[]',true),('111:772',a,81,'ja','[]',true);
 INSERT INTO public.assistant_support_cases(club_id,bot_id,chat_id,offer_key,decision_key)
 VALUES(a,111,81,'111:771','111:772') RETURNING id INTO ticket_id;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 PERFORM public.assistant_case_action(a,ticket_id,'take');
 IF public.assistant_customer(a,ticket_id) IS NOT NULL THEN RAISE EXCEPTION 'unshared'; END IF;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 IF public.assistant_my_sharing(a,link)->>'revision' IS DISTINCT FROM '0' THEN RAISE EXCEPTION 'initial scope'; END IF;
 PERFORM public.assistant_share_customer(a,link,ticket_id,true);
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 r:=public.assistant_customer(a,ticket_id);
 IF r IS NULL OR r ? 'activity' THEN RAISE EXCEPTION 'basic consent expanded'; END IF;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM public.assistant_share_customer(a,link,ticket_id,false);
 rev:=public.assistant_my_sharing(a,link)->>'revision';
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 IF public.assistant_share_activity(a,link,ticket_id,rev) THEN RAISE EXCEPTION 'agent self grant'; END IF;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 IF public.assistant_share_activity(b,link,ticket_id,rev) OR public.assistant_share_activity(a,link,ticket_id,'0')
 THEN RAISE EXCEPTION 'foreign or stale grant'; END IF;
 IF public.assistant_share_activity(a,link,ticket_id,rev) IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'grant scope'; END IF;
 IF public.assistant_my_sharing(a,link)->>'activity' IS DISTINCT FROM 'true'
 OR public.assistant_customer(a,ticket_id) IS NOT NULL THEN RAISE EXCEPTION 'assignee only'; END IF;
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 r:=public.assistant_customer(a,ticket_id);
 IF r->'activity' IS DISTINCT FROM jsonb_build_object('language','ja','firstDay',first_day,
   'attendanceDays',2,'roomNights',1,'meals',1,'marketing',false)
 THEN RAISE EXCEPTION 'activity %',r->'activity'; END IF;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM public.assistant_marketing_choice(a,link,0,true);
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 IF public.assistant_customer(a,ticket_id)#>>'{activity,marketing}' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'marketing'; END IF;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM public.assistant_share_customer(a,link,ticket_id,false);
 IF public.assistant_share_activity(a,link,ticket_id,rev) OR public.assistant_marketing_choice(a,link,NULL,NULL)->>'enabled' IS DISTINCT FROM 'true'
 THEN RAISE EXCEPTION 'late retry or marketing changed'; END IF;
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 IF public.assistant_customer(a,ticket_id) IS NOT NULL THEN RAISE EXCEPTION 'stale access'; END IF;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM public.assistant_share_customer(a,link,ticket_id,true);
 IF public.assistant_my_sharing(a,link)->>'activity' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'old grant revived'; END IF;
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 r:=public.assistant_customer(a,ticket_id);
 IF r IS NULL OR r ? 'activity' THEN RAISE EXCEPTION 'new basic consent expanded'; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM public.assistant_customer_events WHERE ticket=ticket_id AND action='read')<>4
 THEN RAISE EXCEPTION 'read audit'; END IF;
END $$;
SELECT 'PASS shared check-in evidence, distinct days, correction, 7/30/90 returns, cancelled and mismatched entries';
SELECT 'PASS customer activity, scoped sharing, old consent, assignment, opt-in, withdrawal, stale retry and audit';
