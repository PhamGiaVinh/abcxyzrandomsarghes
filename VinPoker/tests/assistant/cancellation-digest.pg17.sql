\i tests/assistant/relink-digest.pg17.sql
\i supabase/pending-migrations/20270129000045_assistant_arrivals.sql
\i supabase/pending-migrations/20270129000049_assistant_service_cancellations.sql
\i supabase/pending-migrations/20270129000051_assistant_cancellation_digest.sql
\i supabase/pending-migrations/20270129000089_assistant_owner_reach_delivery.sql
ALTER TABLE public.tournament_entries ADD COLUMN checked_in_at timestamptz;
\i supabase/pending-migrations/20270129000093_assistant_returns.sql
\i supabase/pending-migrations/20270129000094_assistant_owner_returns.sql
\i supabase/pending-migrations/20270129000073_assistant_work_measurement.sql
\i supabase/pending-migrations/20270129000074_assistant_verified_cases.sql
\i supabase/pending-migrations/20270129000095_assistant_owner_effort.sql
\i supabase/pending-migrations/20270129000099_assistant_service_usage.sql
\i supabase/pending-migrations/20270129000100_assistant_daily_usage.sql
\i tests/assistant/paid-seats.pg17.sql
\i supabase/pending-migrations/20270129000113_assistant_booking_support.sql
\i supabase/pending-migrations/20270129000114_assistant_owner_booking_support.sql
\i supabase/pending-migrations/20270129000071_assistant_cost_controls.sql
\i supabase/pending-migrations/20270129000116_assistant_model_cost_snapshot.sql
\i supabase/pending-migrations/20270129000117_assistant_link_case_costs.sql
\i supabase/pending-migrations/20270129000123_assistant_bundle_digest.sql
\i supabase/pending-migrations/20270129000124_assistant_digest_model_costs.sql
\i supabase/pending-migrations/20270129000125_assistant_digest_rating_count.sql
\i supabase/pending-migrations/20270129000127_assistant_reply_delivery_digest.sql
\i supabase/pending-migrations/20270129000128_assistant_resolution_digest.sql
\i supabase/pending-migrations/20270129000129_assistant_queue_digest.sql
\i supabase/pending-migrations/20270129000130_assistant_food_work.sql
\i supabase/pending-migrations/20270129000090_assistant_case_followups.sql
\i supabase/pending-migrations/20270129000133_assistant_staff_request_roots.sql
\i supabase/pending-migrations/20270129000134_assistant_queue_request_counts.sql
\i supabase/pending-migrations/20270129000137_assistant_intake_outcomes.sql
\i supabase/pending-migrations/20270129000138_assistant_intake_digest.sql
\i supabase/pending-migrations/20270129000140_assistant_staff_reopen_window.sql
\i supabase/pending-migrations/20270129000141_assistant_staff_reopen_digest.sql
\i supabase/pending-migrations/20270129000143_assistant_effort_coverage.sql
\i supabase/pending-migrations/20270129000151_assistant_followup_delivery.sql
\i supabase/pending-migrations/20270129000155_assistant_invitation_rating_digest.sql
\i supabase/pending-migrations/20270129000156_assistant_seat_history.sql
\i supabase/pending-migrations/20270129000157_assistant_entry_checkins.sql
\i supabase/pending-migrations/20270129000159_assistant_service_accounts.sql
\i supabase/pending-migrations/20270129000160_assistant_room_nights.sql
\i supabase/pending-migrations/20270129000161_assistant_room_allotment.sql
\i supabase/pending-migrations/20270130000082_assistant_ride_slots.sql
DO $$
DECLARE i jsonb:='{"sent":["77:1","77:2"],"confirmed":["77:1"],"unresolved":[],"unknown":["77:3"],"rated":["77:2"]}';
BEGIN
 IF public.assistant_invitation_counts(i) IS DISTINCT FROM '{"sent":2,"confirmed":1,"unresolved":0,"unknown":1,"rated":1}'::jsonb
 OR public.assistant_invitation_counts(i-'rated') IS DISTINCT FROM '{"sent":2,"confirmed":1,"unresolved":0,"unknown":1}'::jsonb
 OR public.assistant_invitation_counts(i||'{"rated":[]}'::jsonb)->>'rated' IS DISTINCT FROM '0'
 OR public.assistant_invitation_counts(i||'{"rated":["77:3"]}'::jsonb) IS NOT NULL
 OR public.assistant_invitation_counts(i||'{"rated":["77:1","77:1"]}'::jsonb) IS NOT NULL
 OR public.assistant_invitation_counts(i||'{"rated":[null]}'::jsonb) IS NOT NULL
 OR public.assistant_invitation_counts(i||'{"unknown":["77:1"]}'::jsonb) IS NOT NULL
 OR public.assistant_invitation_counts(i||'{"unresolved":["77:1"]}'::jsonb) IS NOT NULL
 OR has_function_privilege('service_role','public.assistant_invitation_counts(jsonb)','EXECUTE')
 THEN RAISE EXCEPTION 'invitation cohort evidence'; END IF;
END $$;
DO $$
DECLARE a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); f jsonb;
BEGIN
 f:=jsonb_build_object('created',jsonb_build_array(a,b),'paid',jsonb_build_array(b),
   'shipped',jsonb_build_array(a),'cancelled',jsonb_build_array(a));
 IF public.assistant_food_work(f) IS DISTINCT FROM '{"open":1,"paidOpen":1}'::jsonb
 OR public.assistant_food_work(f-'paid') IS NOT NULL
 OR public.assistant_food_work(f||jsonb_build_object('paid',jsonb_build_array(b,b))) IS NOT NULL
 OR public.assistant_food_work(f||jsonb_build_object('paid',jsonb_build_array(gen_random_uuid()))) IS NOT NULL
 OR public.assistant_food_work('{"created":[],"paid":[],"shipped":[],"cancelled":[]}') IS DISTINCT FROM '{"open":0,"paidOpen":0}'::jsonb
 OR has_function_privilege('service_role','public.assistant_claim_before_food_work(uuid,bigint)','EXECUTE')
 OR has_function_privilege('authenticated','public.assistant_owner_claim(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'food workload or privileges'; END IF;
END $$;
DO $$
DECLARE r jsonb;
BEGIN
 SELECT report INTO STRICT r FROM public.assistant_owner_support_days
 WHERE club_id='92000000-0000-4000-8000-000000000001' AND business_day=current_date-4 AND revision=1;
 IF public.assistant_queue_counts(r) IS DISTINCT FROM '{"opening":1,"backlog":1,"carried":0,"oldestSeconds":3600}'::jsonb
 OR public.assistant_queue_counts(r-'sources') IS NOT NULL
 OR public.assistant_queue_counts(jsonb_set(r,'{sources,waiting}',r#>'{sources,closed}')) IS NOT NULL
 OR public.assistant_queue_counts(jsonb_set(r,'{backlog}','2')) IS NOT NULL
 OR has_function_privilege('service_role','public.assistant_claim_before_queue(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'queue scope or source mismatch'; END IF;
 DECLARE x text:=r#>>'{sources,opened,0}'; y text:=r#>>'{sources,closed,0}'; pair jsonb;
 BEGIN
   pair:=r||jsonb_build_object('opened',2,'sources',(r->'sources')||
     jsonb_build_object('opened',jsonb_build_array(x,y)));
   IF public.assistant_queue_counts(pair||jsonb_build_object('staffRequestRoots',jsonb_build_object(x,y,y,y)))->>'staffRequests' IS DISTINCT FROM '1'
   OR public.assistant_queue_counts(pair||jsonb_build_object('staffRequestRoots',jsonb_build_object(x,x,y,y)))->>'staffRequests' IS DISTINCT FROM '2'
   OR public.assistant_queue_counts(pair||jsonb_build_object('staffRequestRoots',jsonb_build_object(x,y,y,x))) ? 'staffRequests'
   OR public.assistant_queue_counts(pair||jsonb_build_object('staffRequestRoots',jsonb_build_object(x,y))) ? 'staffRequests'
   THEN RAISE EXCEPTION 'staff request count mismatch'; END IF;
   DECLARE t text:=gen_random_uuid()::text; sample jsonb; current_counts jsonb;
   BEGIN
     sample:=pair||jsonb_build_object('staffReopen7',jsonb_build_object('eligible',jsonb_build_array(x,y),
       'reopened',jsonb_build_object(x,t),'unobserved',jsonb_build_array(gen_random_uuid())));
     current_counts:=public.assistant_queue_counts(sample);
     IF current_counts IS NULL OR NOT (current_counts @> '{"reopenEligible":2,"reopened":1,"reopenExcluded":1}'::jsonb)
       OR current_counts::text LIKE '%'||t||'%'
       OR public.assistant_queue_counts(jsonb_set(sample,'{staffReopen7,eligible}',jsonb_build_array(x,x))) ? 'reopened'
       OR public.assistant_queue_counts(jsonb_set(sample,'{staffReopen7,reopened}',jsonb_build_object(x,t,y,t))) ? 'reopened'
       OR public.assistant_queue_counts(jsonb_set(sample,'{staffReopen7,unobserved}',jsonb_build_array(t))) ? 'reopened'
       OR public.assistant_queue_counts(jsonb_set(sample,'{staffReopen7,eligible}',jsonb_build_array(y))) ? 'reopened'
       OR has_function_privilege('service_role','public.assistant_queue_before_reopen(jsonb)','EXECUTE')
     THEN RAISE EXCEPTION 'reopen count or privacy'; END IF;
   END;
 END;
 r:=jsonb_set(jsonb_set(r,'{sources,opened}','[]'),'{opened}','0');
 IF public.assistant_queue_counts(r) IS DISTINCT FROM '{"opening":2,"backlog":1,"carried":1,"oldestSeconds":3600}'::jsonb
 THEN RAISE EXCEPTION 'carry-over mismatch'; END IF;
END $$;
DO $$
DECLARE data jsonb:='{"currency":"USD","unit":"micros","calls":[]}';
 item jsonb:=jsonb_build_object('request',gen_random_uuid(),'reserved','300','actual',NULL);
BEGIN
 IF has_function_privilege('authenticated','public.assistant_digest_model_costs(jsonb)','EXECUTE')
 OR has_function_privilege('service_role','public.assistant_digest_model_costs(jsonb)','EXECUTE')
 OR public.assistant_digest_model_costs('{}') IS NOT NULL
 OR public.assistant_digest_model_costs(data) IS DISTINCT FROM '{"calls":0,"settled":0,"actual":null,"held":"0"}'::jsonb
 OR public.assistant_digest_model_costs(jsonb_set(data,'{calls}',jsonb_build_array(item))) IS DISTINCT FROM
   '{"calls":1,"settled":0,"actual":null,"held":"300"}'::jsonb
 OR public.assistant_digest_model_costs(jsonb_set(data,'{calls}',jsonb_build_array(item,item))) IS NOT NULL
 OR public.assistant_digest_model_costs(jsonb_set(data,'{calls}',jsonb_build_array(item-'actual'))) IS NOT NULL
 OR public.assistant_digest_model_costs(jsonb_set(data,'{calls}',jsonb_build_array(item||'{"actual":"0"}'))) IS DISTINCT FROM
   '{"calls":1,"settled":1,"actual":"0","held":"0"}'::jsonb
 THEN RAISE EXCEPTION 'owner cost aggregate mismatch'; END IF;
END $$;
DO $$
DECLARE fresh uuid; quote_id uuid; sid uuid; oid uuid; kind_name text; visit timestamptz; measured uuid; a uuid:='92000000-0000-4000-8000-000000000001'; actor uuid:='91000000-0000-4000-8000-000000000001';
 other_link uuid; other_j uuid:=gen_random_uuid(); other_order uuid:=gen_random_uuid(); missing uuid:=gen_random_uuid();
 check_a uuid:=gen_random_uuid(); check_b uuid:=gen_random_uuid(); check_c uuid:=gen_random_uuid();
 check_tour uuid:='93000000-0000-4000-8000-000000000001'; guest uuid:=gen_random_uuid(); foreign_tour uuid:=gen_random_uuid();
 snap public.assistant_owner_support_days; v jsonb; lo timestamptz; hi timestamptz; binding_id uuid;
 j uuid:=gen_random_uuid(); orders uuid[]; payload jsonb; n integer; state_name text; opened timestamptz; decided timestamptz;
BEGIN
 SELECT * INTO STRICT snap FROM public.assistant_owner_support_days WHERE club_id=a AND revision=3;
 lo:=(snap.report->>'start')::timestamptz;
 hi:=(snap.report->>'endExclusive')::timestamptz;
 SELECT id INTO STRICT binding_id FROM public.assistant_links WHERE club_id=a;
 SELECT array_agg(gen_random_uuid()) INTO orders FROM generate_series(1,6);
 SELECT jsonb_agg(jsonb_build_object('id',orders[i],'kind',CASE WHEN i=1 THEN 'room' ELSE 'ride' END,
 'status','CONFIRMED','slots',CASE WHEN i=1 THEN '[{},{}]'::jsonb ELSE '[{}]'::jsonb END))
 INTO payload FROM generate_series(1,6) i;
 INSERT INTO public.assistant_journeys(id,binding,request_id,slots,quote,expires_at,result)
 VALUES(j,binding_id,905,'{}','{}',lo,jsonb_build_object('orders',payload,'checked_at',lo-interval '2 days'));
 FOR n IN 1..6 LOOP
   opened:=CASE WHEN n IN (1,5) THEN lo-interval '1 day' WHEN n=6 THEN hi ELSE lo END;
   decided:=CASE n WHEN 1 THEN lo WHEN 2 THEN hi-interval '1 second' WHEN 3 THEN hi
     WHEN 4 THEN lo+interval '1 hour' WHEN 5 THEN lo-interval '1 second' END;
   state_name:=CASE WHEN n=6 THEN 'REQUESTED' WHEN n=4 THEN 'DECLINED' ELSE 'CANCELLED' END;
   INSERT INTO public.assistant_service_cancellations(order_id,journey,requested_at,state,decided_at,decided_by,clearance_ref)
   VALUES(orders[n],j,opened,state_name,decided,CASE WHEN decided IS NOT NULL THEN actor END,
     CASE WHEN state_name='CANCELLED' THEN 'TEST-CLEARANCE' END);
 END LOOP;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES('92000000-0000-4000-8000-000000000002',actor,112,81,lo) RETURNING id INTO other_link;
 INSERT INTO public.assistant_journeys(id,binding,request_id,slots,quote,expires_at,result)
 VALUES(other_j,other_link,906,'{}','{}',lo,jsonb_build_object('orders',jsonb_build_array(
 jsonb_build_object('id',other_order,'status','CONFIRMED','kind','ride','slots','[{}]'::jsonb)),'checked_at',lo));
 INSERT INTO public.assistant_service_cancellations(order_id,journey,requested_at)
 VALUES(other_order,other_j,lo);
 -- One account checks in and boards twice. A third ride is at the exclusive end.
 FOR n IN 1..4 LOOP
   sid:=gen_random_uuid(); oid:=gen_random_uuid();
   kind_name:=CASE WHEN n=1 THEN 'room' ELSE 'ride' END;
   visit:=CASE WHEN n=1 THEN lo WHEN n=2 THEN hi-interval '2 seconds' WHEN n=3 THEN hi-interval '1 second' ELSE hi END;
   INSERT INTO public.assistant_inventory(id,club_id,resource,kind,label,starts_at,capacity,reserved,price)
   VALUES(sid,a,sid,kind_name,'TEST',lo,2,1,100);
   INSERT INTO public.assistant_journeys(binding,request_id,slots,quote,expires_at,result)
   VALUES(binding_id,920+n,ARRAY[sid],'{}',lo,jsonb_build_object('checked_at',lo-interval '2 days',
     'orders',jsonb_build_array(jsonb_build_object('id',oid,'resource',sid,'kind',kind_name,'status','CONFIRMED',
       'slots',jsonb_build_array(jsonb_build_object('id',sid,'start',extract(epoch FROM lo)))))));
   SET LOCAL ROLE authenticated;
   PERFORM set_config('request.jwt.claim.sub',actor::text,true);
   PERFORM public.assistant_verify_usage(a,sid,oid,visit,'USAGE-TEST-'||n);
   IF n=1 THEN PERFORM public.assistant_verify_room_night(a,sid,oid,'NIGHT-TEST-01'); END IF;
   RESET ROLE;
 END LOOP;
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,queued_at,finished_at,message_id)
 VALUES('987:1',a,101,'vi','[{"id":"hours","version":1}]',false,'accepted',lo,lo+interval '1 second',11);
 UPDATE public.assistant_replies SET feedback_invited=true WHERE event_key='987:1';
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,queued_at,finished_at,message_id,feedback_invited)
 VALUES('987:8',a,102,'vi','[{"id":"hours","version":1}]',false,'accepted',lo,lo+interval '2 seconds',13,true);
 IF has_function_privilege('service_role','public.assistant_claim_before_resolution(uuid,bigint)','EXECUTE')
 OR has_function_privilege('authenticated','public.assistant_owner_claim(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'resolution claim grants'; END IF;
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,queued_at,claimed_at,finished_at,message_id)
 VALUES('987:2',a,101,'vi','[]',true,'queued',lo,NULL,NULL,NULL),
 ('987:3',a,101,'vi','[]',true,'suppressed',lo,NULL,lo,NULL),
 ('987:4',a,101,'vi','[]',true,'unknown',lo,lo,lo,NULL),
 ('987:5',a,101,'vi','[]',true,'accepted',lo,lo,hi,12),
 ('987:6',a,101,'vi','[]',true,'sending',lo,hi,NULL,NULL),
 ('987:7',a,101,'vi','[]',true,'sending',hi,hi,NULL,NULL);
 INSERT INTO public.assistant_request_intake(event_key) VALUES('987:1'),('987:8'),('987:3'),('987:7');
 -- Fixed request from budgetSelector for TEST A and 987:1, plus unrelated usage.
 INSERT INTO public.assistant_model_calls(request_id,club_id,dept,model,business_day,reserved,actual,started_at,settled_at)
 VALUES('7e8d59b2-08c2-8577-acc6-fa624a57e380',a,'concierge','local',snap.business_day,250,125,lo,lo+interval '1 second'),
 (gen_random_uuid(),a,'concierge','local',snap.business_day,300,NULL,lo,NULL);
 INSERT INTO public.assistant_feedback_events VALUES('987:1','resolution',1,lo+interval '1 minute'),('987:1','rating',4,lo+interval '2 minutes');
 INSERT INTO public.tournament_entries(tournament_id,player_id,entry_no,source,status,checked_in_at)
 VALUES('93000000-0000-4000-8000-000000000001',actor,1,'online','seated',lo-interval '7 days');
 -- Check-ins have their own window, independent of purchase and seat dates.
 INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,status)
 VALUES(foreign_tour,'92000000-0000-4000-8000-000000000002','TEST CHECKIN B',lo,100,'scheduled');
 INSERT INTO public.tournament_entries(id,tournament_id,player_id,entry_no,source,status,checked_in_at)
 VALUES(check_a,check_tour,actor,2,'online','busted',lo),
 (check_b,check_tour,actor,3,'online','seated',hi-interval '1 microsecond'),
 (check_c,check_tour,guest,1,'manual','finished',lo+interval '2 hours'),
 (gen_random_uuid(),check_tour,guest,2,'manual','seated',hi),
 (gen_random_uuid(),check_tour,guest,3,'manual','cancelled',lo),
 (gen_random_uuid(),foreign_tour,guest,1,'manual','seated',lo);
 INSERT INTO public.tournament_entries(tournament_id,player_id,entry_no,source,status,checked_in_at,registration_id)
 SELECT check_tour,guest,4,'online','seated',lo,id FROM public.tournament_registrations WHERE reference_code='TEST2';
 -- Synthetic combined outcomes. A later cancellation of an expired quote
 -- must not move the original expiry to a different operating day.
 FOR n IN 1..9 LOOP
   fresh:=gen_random_uuid();
   INSERT INTO public.assistant_registration_quotes(binding,tournament_id,request_id,terms,expires_at)
   VALUES(CASE WHEN n=8 THEN other_link ELSE binding_id END,'93000000-0000-4000-8000-000000000001',960+n,'{}',hi)
   RETURNING id INTO quote_id;
   INSERT INTO public.assistant_journeys(id,binding,request_id,slots,quote,expires_at)
   VALUES(fresh,CASE WHEN n=8 THEN other_link ELSE binding_id END,960+n,'{}','{}',hi);
   INSERT INTO public.assistant_bundles(journey,registration,preview,expires_at,result)
   SELECT fresh,id,'{}',CASE WHEN n=6 THEN hi WHEN n=7 THEN lo-interval '1 second' ELSE lo END,
     CASE WHEN n=9 THEN jsonb_build_object('status','NEEDS_REVIEW') WHEN n IN (1,6,7,8) THEN NULL WHEN n=2 THEN jsonb_build_object('status','EXPIRED','checked_at',hi)
     WHEN n=3 THEN jsonb_build_object('status','CANCELLED','checked_at',lo)
     ELSE jsonb_build_object('status',CASE WHEN n=4 THEN 'PARTIALLY_CONFIRMED' ELSE 'CONFIRMED' END,
       'services',jsonb_build_object('checked_at',hi-interval '1 second')) END
   FROM public.assistant_registration_quotes WHERE id=quote_id;
 END LOOP;
 INSERT INTO public.assistant_owner_support_days(club_id,business_day,revision,report)
 VALUES(a,snap.business_day,4,snap.report||jsonb_build_object('revision',4,
 'privateFollowup',jsonb_build_array(
   jsonb_build_object('day',snap.business_day-1,'complete',false,'accepted',orders[4:4],
     'accounts',orders[4:4],'responded','[]'::jsonb),
   jsonb_build_object('day',snap.business_day-7,'complete',true,'accepted',orders[5:5],
     'accounts',orders[5:5],'responded',orders[5:5])),
 'privateCampaigns',jsonb_build_object(
 'accepted',orders[1:3],'accounts',orders[1:2],'responded',orders[2:2]))) RETURNING report INTO v;
 IF v#>'{sources,opened}' IS DISTINCT FROM '[]'::jsonb OR v->'staffRequestRoots' IS DISTINCT FROM '{}'::jsonb
 OR public.assistant_queue_counts(v)->>'staffRequests' IS DISTINCT FROM '0'
 THEN RAISE EXCEPTION 'revision 4 staff request mismatch %, %',v->'opened',public.assistant_queue_counts(v); END IF;
 IF v#>'{replyDelivery,sources}' IS DISTINCT FROM '{"987:2":"queued","987:3":"suppressed","987:4":"unknown","987:5":"pending","987:6":"queued"}'::jsonb
 OR v#>'{replyDelivery,counts}' IS DISTINCT FROM '{"total":5,"queued":2,"pending":1,"unknown":1,"suppressed":1}'::jsonb
 OR snap.report ? 'replyDelivery' THEN RAISE EXCEPTION 'delivery cutoff %',v->'replyDelivery'; END IF;
 IF v#>'{bundles,counts}' IS DISTINCT FROM '{"undated":1,"confirmed":1,"partial":1,"review":0,"expired":2,"cancelled":1}'::jsonb
   OR (SELECT count(*) FROM jsonb_each(v#>'{bundles,sources}'))<>5 OR snap.report ? 'bundles' OR v#>>'{bundles,undatedSources,0}' IS DISTINCT FROM fresh::text
 THEN RAISE EXCEPTION 'combined outcome cohort %',v#>'{bundles,counts}'; END IF;
 IF jsonb_array_length(v#>'{registrations,created}') IS DISTINCT FROM 6 OR
    jsonb_array_length(v#>'{registrations,players}') IS DISTINCT FROM 1 OR
    jsonb_array_length(v#>'{registrations,reentries}') IS DISTINCT FROM 0 OR
    (SELECT array_agg(r.reference_code::text ORDER BY r.reference_code)
     FROM public.tournament_registrations r WHERE r.club_id=a
     AND (v#>'{registrations,paid}') ? r.id::text)
    IS DISTINCT FROM ARRAY['SEAT-TEST-1','SEAT-TEST-2','SEAT-TEST-3','SEAT-TEST-4','SEAT-TEST-5']
 THEN RAISE EXCEPTION 'registration cutoff cohort mismatch'; END IF;
 IF snap.report ? 'entryCheckins' OR ((v->'entryCheckins')-'groups') IS DISTINCT FROM '{"people":2,"visits":3}'::jsonb
 OR NOT EXISTS(SELECT FROM jsonb_array_elements(v#>'{entryCheckins,groups}') g WHERE g=jsonb_build_array(
   jsonb_build_object('entry',check_a,'tour',check_tour,'at',lo),
   jsonb_build_object('entry',check_b,'tour',check_tour,'at',hi-interval '1 microsecond')))
 OR NOT EXISTS(SELECT FROM jsonb_array_elements(v#>'{entryCheckins,groups}') g WHERE g=jsonb_build_array(
   jsonb_build_object('entry',check_c,'tour',check_tour,'at',lo+interval '2 hours')))
 OR has_function_privilege('service_role','public.assistant_claim_before_checkins(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'entry check-in window, re-entry, actor, club or grants'; END IF;
 IF v#>'{registrations,seatCheck,history}' IS DISTINCT FROM (
   SELECT jsonb_object_agg(e.registration_id,jsonb_build_object('assignment',h.id,'receipt',d.id,'at',h.created_at))
   FROM public.seat_draw_receipts d JOIN public.tournament_entries e ON e.id=d.entry_id
   JOIN public.seat_assignment_history h ON h.entry_id=e.id WHERE d.receipt_code='TEST-SEAT')
 OR has_function_privilege('service_role','public.assistant_claim_before_seat_history(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'seat history evidence'; END IF;
 IF snap.report#>'{registrations,seatCheck}' IS NOT NULL OR
    jsonb_array_length(v#>'{registrations,seatCheck,botPaid}') IS DISTINCT FROM 2 OR
    (SELECT array_agg(value ORDER BY value) FROM jsonb_each_text(v#>'{registrations,seatCheck,states}'))
    IS DISTINCT FROM ARRAY['closed','refunded','review','seated','waiting'] OR
    has_function_privilege('service_role','public.assistant_claim_before_seat_counts(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'seat evidence %',v#>'{registrations,seatCheck}'; END IF;
 IF snap.report ? 'roomAllotment' OR (v->'roomAllotment')-'slots' IS DISTINCT FROM
 '{"capacity":2,"reserved":1,"matched":true,"percent":50}'::jsonb
 OR v#>>'{roomAllotment,slots,0,orders,0}' IS DISTINCT FROM (SELECT order_id::text FROM public.assistant_room_nights WHERE club_id=a)
 THEN RAISE EXCEPTION 'room allotment %',v->'roomAllotment'; END IF;
 IF snap.report ? 'roomNightsUsed' OR v::text LIKE '%NIGHT-TEST-%'
 OR v->'roomNightsUsed' IS DISTINCT FROM (SELECT jsonb_agg(jsonb_build_object(
   'proof',id,'order',order_id,'slot',slot,'start',starts_at)) FROM public.assistant_room_nights WHERE club_id=a)
 OR has_function_privilege('service_role','public.assistant_claim_before_nights(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'night sources, grants or privacy'; END IF;
 IF (v->'serviceUsage')-'orders' IS DISTINCT FROM '{"accounts":1,"rooms":1,"rides":2,"rideSlots":2,"roomAccounts":1,"rideAccounts":1,"bothServices":1}'::jsonb
 OR v#>'{serviceUsage,orders,0,pickup}' IS NOT NULL
 OR (SELECT count(DISTINCT o->>'pickup') FROM jsonb_array_elements(v#>'{serviceUsage,orders}') o
     JOIN public.assistant_service_usage u ON u.order_id=(o->>'id')::uuid AND u.club_id=a AND u.kind='ride'
       AND u.slot::text=o->>'pickup')<>2
 OR v#>>'{serviceUsage,orders,0,firstOfKind}' IS DISTINCT FROM 'true'
 OR v#>>'{serviceUsage,orders,1,firstOfKind}' IS DISTINCT FROM 'true'
 OR v#>>'{serviceUsage,orders,2,firstOfKind}' IS DISTINCT FROM 'false'
 OR v#>>'{serviceUsage,orders,2,first}' IS DISTINCT FROM 'false'
 OR v#>>'{serviceUsage,orders,0,first}' IS DISTINCT FROM 'true'
 OR v#>>'{serviceUsage,orders,1,first}' IS DISTINCT FROM 'false'
 OR v::text LIKE '%USAGE-TEST-%' OR snap.report ? 'serviceUsage'
 OR has_function_privilege('service_role','public.assistant_claim_before_usage(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'usage scope, redaction or historical drift'; END IF;
 IF v#>'{cancellations,counts}' IS DISTINCT FROM '{"opening":1,"received":3,"approved":2,"declined":1,"pending":1,"nights":2,"rides":1}'::jsonb
 OR v->'cancellations'->'orders'->(orders[3]::text)->>'outcome' IS DISTINCT FROM 'REQUESTED'
 OR v->'cancellations'->'orders'->(orders[1]::text)->>'journey' IS DISTINCT FROM j::text
 OR (v->'bookings')-'reviewEvidence' IS DISTINCT FROM snap.report->'bookings'
 OR v#>'{bookings,reviewEvidence}' IS DISTINCT FROM jsonb_build_object(v#>>'{bookings,review,0}',
    jsonb_build_object('kind','ride','tickets','{}'::jsonb))
 OR v IS NULL OR has_function_privilege('service_role','public.assistant_booking_support_counts(jsonb)','EXECUTE') OR v::text LIKE '%TEST-CLEARANCE%'
 OR EXISTS(SELECT FROM public.assistant_owner_support_days WHERE revision<4 AND report ? 'cancellations')
 THEN RAISE EXCEPTION 'cancellation cutoff, custody or snapshot'; END IF;
 IF has_function_privilege('service_role','public.assistant_claim_with_relinks(uuid,bigint)','EXECUTE')
 OR has_function_privilege('service_role','public.assistant_claim_before_coverage(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'claim grants'; END IF;
 BEGIN
   UPDATE public.table_sessions SET closed_at=now() WHERE club_id=a;
   UPDATE public.tournament_entries SET checked_in_at=NULL WHERE id IN (check_a,check_b,check_c);
   UPDATE public.assistant_inventory SET reserved=0 WHERE club_id=a AND kind='room' AND starts_at=lo;
   INSERT INTO public.assistant_service_cancellations(order_id,journey,requested_at) VALUES(missing,j,lo);
   INSERT INTO public.assistant_owner_support_days(club_id,business_day,revision,report)
   VALUES(a,snap.business_day,5,v||'{"revision":5}'::jsonb) RETURNING report INTO payload;
   IF payload#>>'{roomAllotment,matched}' IS DISTINCT FROM 'false' OR payload#>>'{roomAllotment,percent}' IS NOT NULL
   THEN RAISE EXCEPTION 'unmatched room'; END IF;
   IF (SELECT count(*) FROM jsonb_each_text(payload#>'{registrations,seatCheck,states}') WHERE value='review')<>2
   OR NOT EXISTS(SELECT FROM public.assistant_owner_support_days d,
     LATERAL jsonb_each_text(d.report#>'{registrations,seatCheck,states}') s
     WHERE d.club_id=a AND d.revision=4 AND s.value='seated')
   THEN RAISE EXCEPTION 'new seat evidence changed historical report'; END IF;
   IF payload->'entryCheckins' IS DISTINCT FROM '{"people":0,"visits":0,"groups":[]}'::jsonb
   THEN RAISE EXCEPTION 'stale check-in proof in corrected revision'; END IF;
   IF payload#>'{registrations,seatCheck,history}' IS DISTINCT FROM v#>'{registrations,seatCheck,history}'
   THEN RAISE EXCEPTION 'closed session lost prior assignment'; END IF;
   INSERT INTO public.assistant_service_cancellations(order_id,journey,state,decided_at,decided_by,clearance_ref)
   SELECT u.order_id,u.journey,'CANCELLED',now(),u.verified_by,'TEST' FROM public.assistant_service_usage u
   WHERE u.club_id=a AND u.kind='room';
   UPDATE public.seat_assignment_history SET metadata=metadata-'destination_session_id';
   INSERT INTO public.assistant_owner_support_days(club_id,business_day,revision,report)
   VALUES(a,snap.business_day,6,v||'{"revision":6}'::jsonb) RETURNING report INTO payload;
   IF (payload->'roomAllotment')-'slots' IS DISTINCT FROM '{"capacity":2,"reserved":0,"matched":true,"percent":0}'::jsonb
   THEN RAISE EXCEPTION 'cancelled allotment'; END IF;
   IF payload#>'{registrations,seatCheck,history}' IS DISTINCT FROM '{}'::jsonb
   THEN RAISE EXCEPTION 'stale proof survived missing session'; END IF;
   IF payload ? 'cancellations' OR payload->'bookings' IS DISTINCT FROM v->'bookings'
   THEN RAISE EXCEPTION 'incomplete source reported as valid'; END IF;
   RAISE EXCEPTION 'rollback synthetic missing receipt' USING ERRCODE='P0501';
 EXCEPTION WHEN SQLSTATE 'P0501' THEN NULL; END;
 DECLARE summary jsonb:=public.assistant_queue_counts(v); invalid jsonb;
 BEGIN
   IF summary IS NULL OR NOT (summary @> '{"intakeTotal":3,"intakeVerified":1,"intakeStaff":0,"intakeOpen":1,"intakeUnknown":1}'::jsonb)
   OR NOT (summary @> '{"reopenEligible":0,"reopened":0,"reopenExcluded":0}'::jsonb)
   OR summary::text LIKE '%987:%'
   OR has_function_privilege('service_role','public.assistant_queue_before_intake(jsonb)','EXECUTE')
   OR has_function_privilege('authenticated','public.assistant_queue_counts(jsonb)','EXECUTE')
   THEN RAISE EXCEPTION 'intake summary or access'; END IF;
   FOREACH invalid IN ARRAY ARRAY[
     v-'standaloneCases',jsonb_set(v,'{verifiedCases}','{}'),jsonb_set(v,'{feedback,resolved}','[]'),
     jsonb_set(v,'{activity,decisions}','["987:1"]'),
     jsonb_set(v,'{standaloneCases}',(v->'standaloneCases')||jsonb_build_object(gen_random_uuid()::text,
       jsonb_build_object('source','987:8','outcome','open')))
   ] LOOP
     IF public.assistant_queue_counts(invalid) IS DISTINCT FROM (public.assistant_queue_before_intake(v)||
       '{"reopenEligible":0,"reopened":0,"reopenExcluded":0}'::jsonb)
     THEN RAISE EXCEPTION 'unreconciled intake or lost staff backlog'; END IF;
   END LOOP;
 END;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 IF (SELECT jsonb_object_agg(value->>'source',value->>'outcome') FROM jsonb_each(v->'standaloneCases'))
 IS DISTINCT FROM '{"987:1":"verified","987:8":"open","987:3":"unknown"}'::jsonb
 THEN RAISE EXCEPTION 'intake outcomes or cutoff'; END IF;
 SELECT key::uuid INTO STRICT measured FROM jsonb_each_text(v->'verifiedCases') WHERE value='987:1';
 IF v#>'{modelCosts,links}' IS DISTINCT FROM jsonb_build_object('7e8d59b2-08c2-8577-acc6-fa624a57e380',
   jsonb_build_object('caseId',measured,'event','987:1'))
 OR jsonb_array_length(v#>'{modelCosts,calls}') IS DISTINCT FROM 2
 THEN RAISE EXCEPTION 'wrong case attribution'; END IF;
 -- Exercise the actual delivery claim. Undo each trial so the scheduled
 -- HTTP delivery still runs with the final, complete measurement.
 FOR stage IN 1..2 LOOP
   BEGIN
     SET LOCAL ROLE service_role;
     IF NOT public.assistant_owner_subscribe(a,117,81,true,100) THEN RAISE EXCEPTION 'subscribe'; END IF;
     payload:=public.assistant_owner_claim(a,117);
     IF payload->'roomAllotment' IS DISTINCT FROM (v->'roomAllotment')-'slots' THEN RAISE EXCEPTION 'allotment disclosure'; END IF;
     IF payload->'roomNightsUsed' IS DISTINCT FROM '1'::jsonb THEN RAISE EXCEPTION 'night count'; END IF;
     IF payload->'serviceUsage' IS DISTINCT FROM (v->'serviceUsage')-'orders'
     THEN RAISE EXCEPTION 'per-service totals or source disclosure'; END IF;
     IF payload->'entryCheckins' IS DISTINCT FROM '{"people":2,"visits":3}'::jsonb
     THEN RAISE EXCEPTION 'check-in count or disclosure'; END IF;
     IF payload#>>'{seatCheck,historyVerified}' IS DISTINCT FROM '1' OR payload->'seatCheck' ? 'history'
     THEN RAISE EXCEPTION 'seat history count or redaction'; END IF;
     IF payload->'invitationCounts' IS DISTINCT FROM '{"sent":2,"confirmed":1,"unresolved":0,"unknown":0,"rated":1}'::jsonb
     THEN RAISE EXCEPTION 'wrong invitation counts'; END IF;
     IF payload ? 'effort' OR payload->'effortCoverage' IS DISTINCT FROM
       jsonb_build_object('cases',1,'measured',0,'missingTime',2-stage,'missingSample',stage-1)
       OR public.assistant_owner_claim(a,117) IS NOT NULL
     THEN RAISE EXCEPTION 'missing effort evidence at stage %',stage; END IF;
     RAISE EXCEPTION 'undo trial claim' USING ERRCODE='P0502';
   EXCEPTION WHEN SQLSTATE 'P0502' THEN NULL; END;
   IF stage=1 THEN PERFORM public.assistant_record_work(a,measured,'faq',2,60,40,NULL,NULL); END IF;
 END LOOP;
 PERFORM public.assistant_record_work(a,gen_random_uuid(),'faq',2,60,NULL,snap.business_day-30,'vi');
 PERFORM public.assistant_record_work(a,gen_random_uuid(),'faq',2,91,NULL,snap.business_day-1,'vi');
 PERFORM public.assistant_record_work(a,gen_random_uuid(),'faq',2,900,NULL,snap.business_day-31,'vi');
 IF (public.assistant_work_report(a,snap.business_day,4,snap.business_day-30,snap.business_day-1)->>'savedSeconds')::numeric IS DISTINCT FROM -24.5
 THEN RAISE EXCEPTION 'owner effort mismatch'; END IF;
 IF public.assistant_owner_support(a,snap.business_day) IS DISTINCT FROM v
 OR public.assistant_owner_support(a,current_date-44)#>>'{cancellations,counts,pending}' IS DISTINCT FROM '0'
 THEN RAISE EXCEPTION 'owner cancellation read'; END IF;
END $$;
SELECT 'PASS midnight-spanning queue, 06:00 boundaries, inventory units and original attribution';
