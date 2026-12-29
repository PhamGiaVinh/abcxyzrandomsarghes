\i tests/assistant/cancellation-digest.pg17.sql
\i supabase/pending-migrations/20270129000012_assistant_customer.sql
\i supabase/pending-migrations/20270129000084_assistant_marketing_choices.sql
\i supabase/pending-migrations/20270129000144_assistant_customer_activity.sql
\i supabase/pending-migrations/20270129000145_assistant_case_categories.sql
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
 ('93000000-0000-4000-8000-000000000001',u,2,'online','busted',
 ((first_day+1)+time '05:59:59') AT TIME ZONE 'Asia/Ho_Chi_Minh');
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
   'attendanceDays',1,'roomNights',1,'meals',1,'marketing',false)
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
SELECT 'PASS customer activity, scoped sharing, old consent, assignment, opt-in, withdrawal, stale retry and audit';
