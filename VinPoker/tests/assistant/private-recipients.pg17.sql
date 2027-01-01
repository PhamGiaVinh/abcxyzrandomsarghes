\i supabase/pending-migrations/20270129000011_assistant_identity.sql
\i supabase/pending-migrations/20270129000084_assistant_marketing_choices.sql
\i supabase/pending-migrations/20270129000111_assistant_private_recipients.sql
\i supabase/pending-migrations/20270129000126_assistant_private_authorize.sql
\i supabase/pending-migrations/20270129000086_assistant_private_schedule.sql
\i supabase/pending-migrations/20270129000087_assistant_private_responses.sql
\i supabase/pending-migrations/20270129000003_assistant_reply_outbox.sql
\i supabase/pending-migrations/20270129000004_assistant_reply_context.sql
\i supabase/pending-migrations/20270129000005_assistant_clarifications.sql
\i supabase/pending-migrations/20270129000006_assistant_pending_question.sql
\i supabase/pending-migrations/20270129000007_assistant_club_calendar.sql
\i supabase/pending-migrations/20270129000136_assistant_request_intake.sql
\i supabase/pending-migrations/20270129000008_assistant_support_consent.sql
\i supabase/pending-migrations/20270129000009_assistant_support_handoff.sql
\i supabase/pending-migrations/20270129000010_assistant_staff_replies.sql
ALTER TABLE public.club_settings ADD COLUMN timezone text;
\i supabase/pending-migrations/20270129000013_assistant_owner_support.sql
\i supabase/pending-migrations/20270129000014_assistant_activity.sql
\i supabase/pending-migrations/20270129000016_assistant_daily_schedule.sql
\i supabase/pending-migrations/20270129000018_assistant_owner_delivery.sql
\i supabase/pending-migrations/20270129000071_assistant_cost_controls.sql
\i supabase/pending-migrations/20270129000116_assistant_model_cost_snapshot.sql
\i supabase/pending-migrations/20270129000082_assistant_support_corrections.sql
\i supabase/pending-migrations/20270129000088_assistant_private_campaign_digest.sql
-- This fixture creates the channel table before the reconciliation schema.
-- Include club_id while the daily trigger is active, then roll it back with the test.
\i supabase/pending-migrations/20270129000083_assistant_telegram_reach.sql
\i tests/assistant/management-setup.pg17.sql
\i supabase/pending-migrations/20270129000034_assistant_bundle.sql
\i supabase/pending-migrations/20270129000123_assistant_bundle_digest.sql
\i supabase/pending-migrations/20270129000124_assistant_digest_model_costs.sql
\i supabase/pending-migrations/20270129000150_assistant_private_followup.sql
\i supabase/pending-migrations/20270129000151_assistant_followup_delivery.sql
\i supabase/pending-migrations/20270129000152_assistant_private_reaction.sql
\i supabase/pending-migrations/20270129000153_assistant_private_response_consent.sql
BEGIN;
ALTER TABLE public.post_channel_status ADD COLUMN club_id uuid;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 u uuid:='91000000-0000-4000-8000-000000000001'; v uuid:='91000000-0000-4000-8000-000000000002';
 post uuid:=current_setting('test.post')::uuid; payload jsonb:=current_setting('test.payload')::jsonb;
 claimed timestamptz:=current_setting('test.claim')::timestamptz;
 meal_tour uuid:=gen_random_uuid(); rid uuid:=gen_random_uuid(); desk uuid:=gen_random_uuid();
 logical uuid:=gen_random_uuid(); sess uuid:=gen_random_uuid(); entry uuid:=gen_random_uuid(); seat uuid:=gen_random_uuid();
 tour uuid:=gen_random_uuid(); registration uuid:=gen_random_uuid();
 bank1 uuid:=gen_random_uuid(); bank2 uuid:=gen_random_uuid(); partial_id uuid; balance_id uuid;
 food_quote uuid:=gen_random_uuid(); meal uuid:=gen_random_uuid(); payment uuid:=gen_random_uuid();
 planner uuid:='91000000-0000-4000-8000-000000000003';
 dealer uuid:=gen_random_uuid(); template uuid:=gen_random_uuid(); proposal uuid:=gen_random_uuid();
 work_day date; starts timestamptz; ends timestamptz; receipt jsonb; ticket uuid; effort jsonb;
 room uuid:=gen_random_uuid(); ride uuid:=gen_random_uuid(); slots uuid[]; journey uuid; outcome jsonb;
 room_order uuid; ride_order uuid; bookings jsonb;
 -- Same budgetSelector vector as work.pg17.sql for initiating offer 411:1.
 call_id uuid:='5c463257-6552-850b-bdb8-7cfed315a797'; expected_calls jsonb;
 early text; ready text; report_day date; original jsonb; corrected jsonb; request_id uuid:=gen_random_uuid();
 rev uuid; x uuid:=gen_random_uuid(); y uuid:=gen_random_uuid(); preview jsonb; bid uuid; job jsonb; token uuid; due timestamptz; other uuid:=gen_random_uuid(); second_token uuid:=gen_random_uuid(); d date:=current_date-7; lo timestamptz;
BEGIN
 SELECT id INTO STRICT rev FROM public.assistant_campaign_reviews WHERE post_id=current_setting('test.post')::uuid AND approved_at IS NOT NULL;
 INSERT INTO public.assistant_links(id,club_id,actor,bot,chat,confirmed_at) VALUES(x,a,u,411,81,now()),(y,a,v,411,82,now());
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',v::text,true);
 PERFORM public.assistant_marketing_choice(a,y,0,true);
 BEGIN PERFORM public.assistant_private_preview(a,rev,411); RAISE EXCEPTION 'foreign approval';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM public.assistant_marketing_choice(a,x,0,true);
 preview:=public.assistant_private_preview(a,rev,411);
 bid:=(preview->>'batch')::uuid;
 IF preview->>'recipients' IS DISTINCT FROM '2' THEN RAISE EXCEPTION 'audience'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_private_claim_due(a,411) IS NOT NULL THEN RAISE EXCEPTION 'unapproved'; END IF;
 SET LOCAL ROLE authenticated;
 IF NOT public.assistant_private_approve(a,bid) THEN RAISE EXCEPTION 'approval'; END IF;
 PERFORM public.assistant_marketing_choice(a,x,1,false);
 SET LOCAL ROLE service_role;
 RESET ROLE;
 SELECT send_at INTO STRICT due FROM public.assistant_campaign_reviews WHERE id=rev;
 IF EXISTS(SELECT FROM public.assistant_private_due(a,411,due-interval '1 microsecond'))
 OR EXISTS(SELECT FROM public.assistant_private_due(a,411,due+interval '24 hours'))
 OR NOT EXISTS(SELECT FROM public.assistant_private_due(a,411,due) t WHERE t=bid)
 OR NOT EXISTS(SELECT FROM public.assistant_private_due(a,411,due+interval '24 hours'-interval '1 microsecond') t WHERE t=bid)
 THEN RAISE EXCEPTION 'schedule boundaries'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_private_claim_due(a,412) IS NOT NULL THEN RAISE EXCEPTION 'wrong bot'; END IF;
 FOR i IN 1..2 LOOP
   job:=public.assistant_private_claim_due(a,411);
   IF job->>'suppressed'='true' THEN CONTINUE; END IF;
   IF job->>'chat' IS DISTINCT FROM '82' OR job->>'body' IS DISTINCT FROM 'final' THEN RAISE EXCEPTION 'wrong recipient %',job; END IF;
   token:=(job->>'attempt')::uuid;
 END LOOP;
 IF token IS NULL OR public.assistant_private_claim_due(a,411) IS NOT NULL OR public.assistant_private_claim(a,bid,411) IS NOT NULL THEN RAISE EXCEPTION 'repeat'; END IF;
 IF public.assistant_private_authorize(a,412,token,82,'final') IS NOT NULL
 OR public.assistant_private_authorize(a,411,token,81,'final') IS NOT NULL
 OR public.assistant_private_authorize(gen_random_uuid(),411,token,82,'final') IS NOT NULL
 THEN RAISE EXCEPTION 'authorization scope'; END IF;
 BEGIN
   SET LOCAL ROLE authenticated;
   PERFORM set_config('request.jwt.claim.sub',v::text,true);
   PERFORM public.assistant_marketing_choice(a,y,1,false);
   SET LOCAL ROLE service_role;
   IF public.assistant_private_authorize(a,411,token,82,'final') IS DISTINCT FROM false
   OR public.assistant_private_finish(a,token,'accepted',987) THEN RAISE EXCEPTION 'late withdrawal'; END IF;
   RAISE SQLSTATE 'ZX005';
 EXCEPTION WHEN SQLSTATE 'ZX005' THEN NULL; END;
 BEGIN
   IF public.assistant_private_authorize(a,411,token,82,'changed') IS DISTINCT FROM false
   THEN RAISE EXCEPTION 'body drift'; END IF;
   RAISE SQLSTATE 'ZX005';
 EXCEPTION WHEN SQLSTATE 'ZX005' THEN NULL; END;
 IF public.assistant_private_authorize(a,411,token,82,'final') IS DISTINCT FROM true
 OR public.assistant_private_authorize(a,411,token,82,'final') IS NOT NULL
 THEN RAISE EXCEPTION 'single send authorization'; END IF;
 FOREACH job IN ARRAY ARRAY['"failed"'::jsonb,'"unknown"'::jsonb] LOOP
   BEGIN
     IF NOT public.assistant_private_finish(a,token,job#>>'{}',NULL) OR public.assistant_private_claim(a,bid,411) IS NOT NULL
     THEN RAISE EXCEPTION 'retry'; END IF;
     RAISE SQLSTATE 'ZX005';
   EXCEPTION WHEN SQLSTATE 'ZX005' THEN NULL; END;
 END LOOP;
 IF NOT public.assistant_private_finish(a,token,'accepted',42) OR NOT public.assistant_private_finish(a,token,'accepted',42)
 OR public.assistant_private_finish(a,token,'accepted',43) THEN RAISE EXCEPTION 'receipt'; END IF;
 IF public.assistant_private_response(a,411,81,42,43) OR public.assistant_private_response(a,412,82,42,43)
 OR public.assistant_private_response(a,411,82,41,43) OR public.assistant_private_response(gen_random_uuid(),411,82,42,43)
 OR public.assistant_private_response(a,411,82,42,42) THEN RAISE EXCEPTION 'false campaign response'; END IF;
 IF NOT public.assistant_private_response(a,411,82,42,43) OR NOT public.assistant_private_response(a,411,82,42,43)
 OR NOT public.assistant_private_response(a,411,82,42,44) THEN RAISE EXCEPTION 'direct reply'; END IF;
 SET LOCAL ROLE authenticated;
 IF public.assistant_private_summary(a,bid) IS DISTINCT FROM jsonb_build_object('batch',bid,'total',2,'accepted',1,
 'responded',1,'evidence',jsonb_build_array(token)) THEN RAISE EXCEPTION 'duplicate campaign response'; END IF;
 PERFORM set_config('request.jwt.claim.sub',v::text,true);
 BEGIN PERFORM public.assistant_private_summary(a,bid); RAISE EXCEPTION 'nonowner summary';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 RESET ROLE;
 IF (SELECT count(*) FROM public.assistant_private_recipients WHERE batch=bid AND state='suppressed' AND binding=x)<>1
 THEN RAISE EXCEPTION 'withdrawal'; END IF;
 SET LOCAL ROLE authenticated;
 job:=public.assistant_private_history(a,bid);
 IF jsonb_array_length(job) IS DISTINCT FROM 2 OR (job @> '[{"state":"accepted","message_id":42},{"state":"suppressed"}]') IS NOT TRUE
 OR job::text LIKE '%chat%' OR public.assistant_private_preview(a,rev,411) IS DISTINCT FROM preview
 THEN RAISE EXCEPTION 'history or preview replay'; END IF;
 RESET ROLE;
 INSERT INTO public.club_settings(club_id,timezone) VALUES(a,'Asia/Ho_Chi_Minh')
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
 lo:=(d+time '06:00') AT TIME ZONE 'Asia/Ho_Chi_Minh';
 UPDATE public.assistant_private_recipients SET finished_at=lo WHERE attempt=token;
 UPDATE public.assistant_private_responses SET recorded_at=lo+interval '24 hours' WHERE attempt=token;
 INSERT INTO public.assistant_private_batches(id,club_id,post_id,review,owner_id,bot,approved_at)
 VALUES(other,a,gen_random_uuid(),rev,u,411,lo);
 INSERT INTO public.assistant_private_recipients(batch,binding,revision,attempt,finished_at,message_id,state)
 VALUES(other,y,1,second_token,lo+interval '1 hour',45,'accepted');
 INSERT INTO public.assistant_private_responses(attempt,reply_id,recorded_at)
 VALUES(second_token,46,lo+interval '2 hours');
 SET LOCAL ROLE authenticated;
 job:=public.assistant_owner_support(a,d)->'privateCampaigns';
 IF job->'accounts' IS DISTINCT FROM jsonb_build_array(token)
 OR job->'responded' IS DISTINCT FROM jsonb_build_array(second_token)
 OR job->'accepted' IS DISTINCT FROM (SELECT jsonb_agg(k ORDER BY k) FROM unnest(ARRAY[token,second_token]) k)
 THEN RAISE EXCEPTION 'campaign cohort %',job; END IF;
 IF public.assistant_owner_support(a,d+1)->'privateCampaigns' IS DISTINCT FROM
 '{"accounts":[],"responded":[],"accepted":[]}'::jsonb THEN RAISE EXCEPTION 'late response leaked'; END IF;
 RESET ROLE;
 -- Exercise both sides of the 07:00 gate without changing the system clock.
 SELECT name INTO STRICT early FROM pg_timezone_names WHERE name LIKE 'Etc/GMT%'
 AND extract(hour FROM statement_timestamp() AT TIME ZONE name)=6 LIMIT 1;
 SELECT name INTO STRICT ready FROM pg_timezone_names WHERE name LIKE 'Etc/GMT%'
 AND extract(hour FROM statement_timestamp() AT TIME ZONE name)=7 LIMIT 1;
 UPDATE public.club_settings SET timezone=early WHERE club_id=a;
 SET LOCAL ROLE authenticated;
 IF NOT public.assistant_daily_schedule(a,true) THEN RAISE EXCEPTION 'owner opt-in'; END IF;
 RESET ROLE;
 IF public.assistant_run_daily()<>0 THEN RAISE EXCEPTION 'early daily'; END IF;
 UPDATE public.club_settings SET timezone=ready WHERE club_id=a;
 report_day:=(statement_timestamp() AT TIME ZONE ready)::date-1;
 lo:=(report_day+time '06:00') AT TIME ZONE ready;
 -- Confirm a real two-night order while the ride sells out after its quote.
 INSERT INTO public.assistant_inventory(club_id,resource,kind,label,starts_at,capacity,price)
 VALUES(a,room,'room','Twin',now()+interval '24 hours',1,500),
       (a,room,'room','Twin',now()+interval '48 hours',1,500),
       (a,ride,'ride','Airport',now()+interval '23 hours',1,80);
 SELECT array_agg(id ORDER BY id) INTO slots FROM public.assistant_inventory WHERE club_id=a;
 SET LOCAL ROLE service_role;
 journey:=(public.assistant_journey_quote(a,411,82,200,ceil(extract(epoch FROM statement_timestamp()))::bigint,slots)->>'id')::uuid;
 RESET ROLE;
 UPDATE public.assistant_inventory SET capacity=0 WHERE resource=ride;
 SET LOCAL ROLE service_role;
 outcome:=public.assistant_journey_confirm(a,411,82,journey);
 IF outcome->>'status' IS DISTINCT FROM 'PARTIALLY_CONFIRMED' OR outcome->>'confirmed_total' IS DISTINCT FROM '1000'
 OR public.assistant_journey_confirm(a,411,82,journey) IS DISTINCT FROM outcome THEN RAISE EXCEPTION 'partial journey'; END IF;
 RESET ROLE;
 SELECT (item->>'id')::uuid INTO STRICT room_order FROM jsonb_array_elements(outcome->'orders') item WHERE item->>'kind'='room';
 SELECT (item->>'id')::uuid INTO STRICT ride_order FROM jsonb_array_elements(outcome->'orders') item WHERE item->>'kind'='ride';
 UPDATE public.assistant_journeys SET result=jsonb_set(result,'{checked_at}',to_jsonb(lo)) WHERE id=journey;
 bookings:=jsonb_build_object('rooms',jsonb_build_object(room_order,2),'rides','[]'::jsonb,
   'review',jsonb_build_array(ride_order),'journeys',jsonb_build_object(room_order,journey,ride_order,journey));
 -- Use the same linked guest as the room and ride. The balance and the kitchen
 -- payment event arrive only during reconciliation, both inside the frozen window.
 INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,status)
 VALUES(tour,a,'Management TEST',lo+interval '6 hours',100,'scheduled');
 INSERT INTO public.tournament_registrations(id,club_id,tournament_id,player_id,reference_code,buy_in,total_pay,committed_at,status)
 VALUES(registration,a,tour,v,'VINREGMGMT0001',100,100,lo,'pending');
 INSERT INTO public.assistant_registration_quotes(binding,tournament_id,request_id,terms,expires_at,registration_id,confirmed_at)
 VALUES(y,tour,211,'{}',lo+interval '1 minute',registration,lo);
 INSERT INTO public.bank_transactions(id,club_id) VALUES(bank1,a),(bank2,a);
 INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,registration_id,bank_transaction_id,direction,method,purpose,
   amount,applied_amount,actor_id,idempotency_key,created_at)
 VALUES(a,tour,registration,bank1,'in','bank','buyin',40,40,u,'owner-partial',lo+interval '1 hour') RETURNING id INTO partial_id;
 -- Food is served at an already seated entry from the prior window. Do not
 -- attach the meal to the pending booking or count the older registration again.
 INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,status)
 VALUES(meal_tour,a,'Seated TEST',lo-interval '1 hour',100,'live');
 INSERT INTO public.tournament_registrations(id,club_id,tournament_id,player_id,reference_code,buy_in,total_pay,committed_at,status)
 VALUES(rid,a,meal_tour,v,'VINREGMGMT0002',100,100,lo-interval '2 hours','confirmed');
 INSERT INTO public.bank_transactions(id,club_id) VALUES(rid,a);
 INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,registration_id,bank_transaction_id,direction,method,purpose,
   amount,applied_amount,actor_id,idempotency_key,created_at)
 VALUES(a,meal_tour,rid,rid,'in','bank','buyin',100,100,u,'owner-seated',lo-interval '1 hour');
   INSERT INTO public.game_tables(id,club_id,table_number) VALUES(desk,a,7);
   INSERT INTO public.table_sessions VALUES(sess,desk,meal_tour,a,NULL);
   INSERT INTO public.tournament_tables(id,tournament_id,table_id,game_table_id,table_session_id,table_number)
   VALUES(logical,meal_tour,desk,desk,sess,7);
   INSERT INTO public.tournament_entries(id,tournament_id,player_id,entry_no,source,status,seat_id,seat_number,registration_id)
   VALUES(entry,meal_tour,v,1,'online','seated',seat,4,rid);
   INSERT INTO public.tournament_seats(id,tournament_id,player_id,entry_id,table_id,seat_number,tournament_table_id,table_session_id)
   VALUES(seat,meal_tour,v,entry,desk,4,logical,sess);
   INSERT INTO public.seat_draw_receipts(tournament_id,entry_id,player_id,display_name,table_id,table_number,seat_id,seat_number,receipt_code,qr_payload,draw_type)
   VALUES(meal_tour,entry,v,'TEST',desk,7,seat,4,'TEST-SEAT','{}','manual');
   INSERT INTO public.seat_assignment_history(tournament_id,entry_id,player_id,to_table_id,to_table_number,to_seat_number,reason,draw_type,actor_user_id,metadata)
   VALUES(meal_tour,entry,v,desk,7,4,'move','manual',u,jsonb_build_object('to_tournament_table_id',logical,
     'destination_session_id',sess,'chip_count_at_move',30000,'receipt_code','TEST-SEAT'));
 IF (public.assistant_registration_status(a,v,rid) @> '{"seat":"current","payment":"confirmed","collection":"matched"}') IS NOT TRUE
 THEN RAISE EXCEPTION 'missing meal seat'; END IF;
 INSERT INTO public.fnb_orders(id,club_id,client_request_id,subtotal_vnd,status,paid_by,paid_at,shipped_at)
 VALUES(meal,a,'assistant:'||food_quote::text,40000,'shipped',u,lo+interval '4 hours',lo+interval '5 hours');
 INSERT INTO public.assistant_fnb_quotes(id,binding,registration_id,request_id,destination,terms,expires_at,order_id,confirmed_at)
 VALUES(food_quote,y,rid,212,jsonb_build_object('table',desk,'seatNumber',4),'{"currency":"VND","method":"cash","total":40000}',
    lo+interval '3 hours 5 minutes',meal,lo+interval '3 hours');
 -- A planner proposes a night shift. Only the reviewing manager may publish.
 work_day:=report_day+3;
 starts:=(work_day+time '21:00') AT TIME ZONE ready;
 ends:=starts+interval '6 hours';
 INSERT INTO auth.users(id) VALUES(planner);
 INSERT INTO public.dealers(id,club_id,user_id,status) VALUES(dealer,a,v,'active');
 INSERT INTO public.dealer_shift_templates VALUES(template,a,'Night',true,starts-interval '1 day',ends-interval '1 day');
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',planner::text,true);
 PERFORM public.assistant_propose_shifts(a,work_day,'test','{}',jsonb_build_array(jsonb_build_object(
   'dealer_id',dealer,'template_id',template,'role','Dealer','scheduled_start_at',starts,'scheduled_end_at',ends)),0,proposal);
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM public.assistant_review_shifts(a,work_day,proposal,1,'approved');
 receipt:=public.assistant_publish_shifts(a,work_day,proposal,1);
 IF receipt->>'proposal_id' IS DISTINCT FROM proposal::text OR receipt->>'run_id' IS NULL
 OR public.assistant_publish_shifts(a,work_day,proposal,1) IS DISTINCT FROM receipt THEN RAISE EXCEPTION 'publication'; END IF;
 RESET ROLE;
 -- Place synthetic evidence inside the period handled by the real daily worker.
 UPDATE public.assistant_shift_reviews SET reviewed_at=lo WHERE proposal_id=proposal;
 UPDATE public.assistant_shift_publications SET published_at=lo+interval '1 hour' WHERE proposal_id=proposal;
 PERFORM public.assistant_queue_reply(a,'411:1',81,'vi','[]',true);
 job:=public.assistant_claim_reply(a,411);
 PERFORM public.assistant_finish_reply(a,'411:1',(job->>'attempt')::uuid,10);
 PERFORM public.assistant_support_decision(a,'411:2',81,11,10,'vi',true);
 SELECT id INTO STRICT ticket FROM public.assistant_support_cases WHERE club_id=a AND decision_key='411:2';
 SET LOCAL ROLE authenticated;
 PERFORM public.assistant_case_action(a,ticket,'take');
 PERFORM public.assistant_case_action(a,ticket,'close');
 RESET ROLE;
 UPDATE public.assistant_support_cases SET opened_at=lo,closed_at=lo+interval '2 hours' WHERE id=ticket;
 UPDATE public.assistant_case_events SET happened_at=lo+CASE WHEN action='take' THEN interval '10 minutes'
 ELSE interval '2 hours' END WHERE case_id=ticket;
 SET LOCAL ROLE authenticated;
 PERFORM public.assistant_record_work(a,ticket,'faq',2,50,10,NULL,NULL);
 PERFORM public.assistant_record_work(a,gen_random_uuid(),'faq',2,120,NULL,report_day-1,'vi');
 RESET ROLE;
 SET LOCAL ROLE service_role;
 IF public.assistant_campaign_begin_send(post,claimed,'telegram','TEST-B',payload||'{"body":"edited"}',false)
 THEN RAISE EXCEPTION 'edited group post reserved'; END IF;
 IF NOT public.assistant_campaign_begin_send(post,claimed,'telegram','TEST-B',payload,false)
 THEN RAISE EXCEPTION 'approved group post blocked'; END IF;
 RESET ROLE;
 -- Synthetic group receipt in the same reporting window, with no private recipient.
 INSERT INTO public.post_channel_status(post_id,club_id,channel,status,sent_at,external_message_id)
 VALUES(post,a,'telegram','sent',lo+interval '30 minutes','TEST-GROUP-1');
 -- Two accepted replies to one peer. A second peer at the cutoff belongs to the next day.
 UPDATE public.assistant_replies SET queued_at=lo,claimed_at=lo,finished_at=lo WHERE event_key='411:1';
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,queued_at,claimed_at,finished_at,message_id)
 VALUES('411:3',a,81,'vi','[]',true,'accepted',lo,lo,lo+interval '1 hour',12),
       ('411:4',a,82,'vi','[]',true,'accepted',lo,lo,lo+interval '24 hours',13);
 UPDATE public.assistant_private_recipients SET finished_at=lo WHERE attempt=token;
 UPDATE public.assistant_private_responses SET recorded_at=lo+interval '1 hour' WHERE attempt=token;
 -- Yesterday's private message receives a reply in today's window.
 UPDATE public.assistant_private_recipients SET finished_at=lo-interval '1 hour' WHERE attempt=second_token;
 UPDATE public.assistant_private_responses SET recorded_at=lo+interval '1 hour' WHERE attempt=second_token;
 INSERT INTO public.assistant_model_calls(request_id,club_id,dept,model,business_day,reserved,started_at)
 VALUES(call_id,a,'concierge','local-test',report_day,350,lo),
 (gen_random_uuid(),a,'concierge','local-test',report_day-1,999,lo-interval '1 second'),
 (gen_random_uuid(),'92000000-0000-4000-8000-000000000002','staff','other',report_day,999,lo);
 expected_calls:=jsonb_build_array(jsonb_build_object('request',call_id,'dept','concierge','model','local-test',
  'reserved','350','actual',NULL));
 IF public.assistant_run_daily()<>1 THEN RAISE EXCEPTION 'missing scheduled report'; END IF;
 IF public.assistant_run_daily()<>0 THEN RAISE EXCEPTION 'duplicate scheduled report'; END IF;
 SET LOCAL ROLE authenticated;
 original:=public.assistant_support_version(a,report_day,1);
 effort:=public.assistant_work_report(a,report_day,1,report_day-30,report_day-1);
 IF effort#>>'{cases,0,id}' IS DISTINCT FROM ticket::text OR (effort->>'savedSeconds')::numeric IS DISTINCT FROM 60
 OR original#>'{sources,closed}' IS DISTINCT FROM jsonb_build_array(ticket)
 OR original#>>'{assignments,0,action}' IS DISTINCT FROM 'take'
 OR original#>>'{assignments,1,action}' IS DISTINCT FROM 'close'
 OR original#>>'{assignments,1,ticket}' IS DISTINCT FROM ticket::text
 OR original#>>'{assignments,1,actor}' IS DISTINCT FROM u::text
 OR jsonb_array_length(original->'shiftActivity') IS DISTINCT FROM 2
 OR original#>>'{shiftActivity,0,action}' IS DISTINCT FROM 'approved'
 OR original#>>'{shiftActivity,0,proposal}' IS DISTINCT FROM proposal::text
 OR original#>>'{shiftActivity,1,action}' IS DISTINCT FROM 'published'
 OR original#>>'{shiftActivity,1,run}' IS DISTINCT FROM receipt->>'run_id'
 THEN RAISE EXCEPTION 'management receipt mismatch'; END IF;
 IF original#>'{registrations,created}' IS DISTINCT FROM jsonb_build_array(registration)
 OR original#>'{registrations,bot}' IS DISTINCT FROM jsonb_build_array(registration)
 OR original#>'{registrations,botTours}' IS DISTINCT FROM jsonb_build_object(registration,tour)
 OR original#>'{registrations,movements}' IS DISTINCT FROM jsonb_build_array(partial_id)
 OR original#>'{registrations,seatCheck,states}' IS DISTINCT FROM '{}'::jsonb
 OR original#>'{registrations,paid}' IS DISTINCT FROM '[]'::jsonb
 OR original->'food' IS DISTINCT FROM jsonb_build_object('created',jsonb_build_array(meal),'paid',jsonb_build_array(meal),
   'shipped',jsonb_build_array(meal),'cancelled','[]'::jsonb)
 OR original#>'{foodSales,sales}' IS DISTINCT FROM 'null'::jsonb
 OR original#>'{foodSales,review}' IS DISTINCT FROM jsonb_build_array(meal)
 THEN RAISE EXCEPTION 'unmatched receipt reported as revenue'; END IF;
 IF original->'bookings' IS DISTINCT FROM bookings
 OR original#>'{modelCosts,links}' IS DISTINCT FROM jsonb_build_object(call_id,jsonb_build_object('caseId',ticket,'event','411:1'))
 OR original#>'{modelCosts,calls}' IS DISTINCT FROM expected_calls THEN RAISE EXCEPTION 'pending cost scope'; END IF;
 IF original->'telegramReach' IS DISTINCT FROM jsonb_build_object(
   'channelPosts',jsonb_build_array(post),'privatePeers','["411:1"]'::jsonb,
   'privateReplies','["411:1","411:3"]'::jsonb)
 THEN RAISE EXCEPTION 'group post and direct replies not attributed to their sources'; END IF;
 IF original->'privateCampaigns' IS DISTINCT FROM jsonb_build_object('accepted',jsonb_build_array(token),
  'accounts',jsonb_build_array(token),'responded',jsonb_build_array(token))
 OR (original->>'start')::timestamptz IS DISTINCT FROM lo
 OR (original->>'endExclusive')::timestamptz IS DISTINCT FROM lo+interval '24 hours'
 THEN RAISE EXCEPTION 'scheduled cohort mismatch'; END IF;
 RESET ROLE;
 IF has_function_privilege('service_role','public.assistant_claim_before_followup(uuid,bigint)','EXECUTE')
 OR has_function_privilege('authenticated','public.assistant_owner_claim(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'claim privilege'; END IF;
 -- Simulate a late change after sealing. Dispatch must read the original revision.
 UPDATE public.assistant_private_responses SET recorded_at=lo+interval '8 days' WHERE attempt=second_token;
 SET LOCAL ROLE service_role;
 IF NOT public.assistant_owner_subscribe(a,222,81,true,701) THEN RAISE EXCEPTION 'owner subscription'; END IF;
 job:=public.assistant_owner_claim(a,222);
 IF job->'privateFollowup' IS DISTINCT FROM jsonb_build_array(jsonb_build_object(
   'day',report_day-1,'complete',false,'accounts',1,'responded',1))
 OR job::text LIKE '%'||second_token::text||'%'
 THEN RAISE EXCEPTION 'missing or unredacted frozen private followup'; END IF;
 IF (job @> jsonb_build_object('club',a,'day',report_day,'revision',1,'chat',81,'bot',222,
    'seatCheck',jsonb_build_object('botPaid',0,'waiting',0,'seated',0),
    'orders',1,'players',1,'botOrders',1,'paidOrders',0,'foodCreated',1,'foodPaid',1,'foodShipped',1,
    'rooms',1,'nights',2,'rides',0,'bookingReview',1,'closed',1,
    'telegramReach',jsonb_build_object('channelPosts',1,'privatePeers',1,'privateReplies',2),
    'privateCampaigns',jsonb_build_object('accepted',1,'accounts',1,'responded',1),
    'effort',jsonb_build_object('savedSeconds',60,'cases',1,'samples',1))) IS NOT TRUE
 OR job ?| ARRAY['assignments','shiftActivity','sources']
 OR job->'modelCosts' IS DISTINCT FROM jsonb_build_object('calls',1,'settled',0,'held','350','actual',NULL)
 THEN RAISE EXCEPTION 'owner delivery mismatch'; END IF;
 PERFORM set_config('fixture.campaign_owner_claim',job::text,true);
 IF NOT public.assistant_owner_finish(a,222,(job->>'attempt')::uuid,702)
 THEN RAISE EXCEPTION 'owner receipt'; END IF;
 IF NOT public.assistant_settle_model(a,call_id,225) THEN RAISE EXCEPTION 'late cost'; END IF;
 RESET ROLE;
 INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,registration_id,bank_transaction_id,direction,method,purpose,
   amount,applied_amount,actor_id,idempotency_key,created_at)
 VALUES(a,tour,registration,bank2,'in','bank','buyin',60,60,u,'owner-balance',lo+interval '2 hours') RETURNING id INTO balance_id;
 INSERT INTO public.fnb_order_events(id,order_id,club_id,action,old_status,new_status,actor)
 VALUES(payment,meal,a,'paid','pending','paid',u);
 -- Reconcile a late receipt from a second send to the same linked person.
 UPDATE public.assistant_private_recipients SET finished_at=lo+interval '2 hours' WHERE attempt=second_token;
 UPDATE public.assistant_private_responses SET recorded_at=lo+interval '3 hours' WHERE attempt=second_token;
 SET LOCAL ROLE authenticated;
 corrected:=public.assistant_correct_support_day(a,report_day,1,request_id,'reconciliation');
 IF corrected#>'{registrations,seatCheck,states}' IS DISTINCT FROM jsonb_build_object(registration,'waiting')
 OR corrected#>'{registrations,seatCheck,botPaid}' IS DISTINCT FROM jsonb_build_array(registration)
 OR corrected#>'{registrations,paid}' IS DISTINCT FROM jsonb_build_array(registration)
 OR corrected#>'{registrations,movements}' IS DISTINCT FROM
   (SELECT jsonb_agg(k ORDER BY k) FROM unnest(ARRAY[partial_id,balance_id]) k)
 OR corrected->'food' IS DISTINCT FROM original->'food'
 OR corrected#>'{foodSales,review}' IS DISTINCT FROM '[]'::jsonb
 OR corrected#>>'{foodSales,sales}' IS DISTINCT FROM '40000'
 OR corrected#>'{foodSales,sources}' IS DISTINCT FROM jsonb_build_array(jsonb_build_object(
    'order',meal,'payment',payment,'sale',true,'cancel',NULL,'amount',40000))
 THEN RAISE EXCEPTION 'reconciled buy-in or F&B evidence mismatch'; END IF;
 IF corrected->'telegramReach' IS DISTINCT FROM original->'telegramReach'
 THEN RAISE EXCEPTION 'private campaign correction changed group or direct reach'; END IF;
 IF corrected->'bookings' IS DISTINCT FROM bookings
 OR corrected#>'{modelCosts,links}' IS DISTINCT FROM original#>'{modelCosts,links}'
 OR corrected->'shiftActivity' IS DISTINCT FROM original->'shiftActivity'
 OR corrected->'assignments' IS DISTINCT FROM original->'assignments'
 OR public.assistant_work_report(a,report_day,2,report_day-30,report_day-1)-'revision' IS DISTINCT FROM effort-'revision'
 OR corrected#>'{modelCosts,calls}' IS DISTINCT FROM jsonb_set(expected_calls,'{0,actual}',to_jsonb('225'::text))
 OR corrected#>'{privateCampaigns,accepted}' IS DISTINCT FROM
    (SELECT jsonb_agg(k ORDER BY k) FROM unnest(ARRAY[token,second_token]) k)
 OR corrected#>'{privateCampaigns,accounts}' IS DISTINCT FROM jsonb_build_array(token)
 OR corrected#>'{privateCampaigns,responded}' IS DISTINCT FROM jsonb_build_array(token)
 OR public.assistant_support_version(a,report_day,1) IS DISTINCT FROM original
 OR public.assistant_support_version(a,report_day,2) IS DISTINCT FROM corrected
 OR public.assistant_correct_support_day(a,report_day,1,request_id,'reconciliation') IS DISTINCT FROM corrected
 THEN RAISE EXCEPTION 'campaign correction mismatch'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_owner_claim(a,222) IS NOT NULL THEN RAISE EXCEPTION 'resent after correction'; END IF;
 RESET ROLE;
 IF NOT EXISTS(SELECT FROM public.assistant_owner_deliveries d0 JOIN public.assistant_delivery_effort e USING(attempt)
   WHERE d0.club_id=a AND d0.business_day=report_day AND d0.revision=1 AND d0.message_id=702
     AND d0.state='accepted' AND e.evidence=effort) THEN RAISE EXCEPTION 'delivery evidence drift'; END IF;
END $$;
SELECT 'CAMPAIGN_OWNER='||current_setting('fixture.campaign_owner_claim');
ROLLBACK;
SELECT 'PASS shared registration balance, food fulfillment and verified sale on correction';
SELECT 'PASS shared owner revision for approved shift, publication, partial booking, staff actions, work and linked charge';
SELECT 'PASS 06/07 daily gate, late cost settlement, group excluded, accepted receipts, unique account, immutable revision and replay';
SELECT 'PASS private audience, second approval, withdrawal before claim, receipt replay, failed and unknown';
