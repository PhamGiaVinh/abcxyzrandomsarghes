-- Only after the two-club archived owner fixture and the current day's delivery.
BEGIN;
\i tests/assistant/owner-responses.pg17.sql
\i tests/assistant/individual-payout.pg17.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002'; d date; hi timestamptz; snap jsonb;
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
 THEN RAISE EXCEPTION 'isolated archive required'; END IF;
 SELECT (r.queued_at AT TIME ZONE s.timezone)::date INTO STRICT d FROM public.assistant_replies r
 JOIN public.club_settings s ON s.club_id=r.club_id WHERE r.club_id=a AND r.event_key='422:1';
 SELECT ((d+1)+time '06:00') AT TIME ZONE timezone INTO STRICT hi FROM public.club_settings WHERE club_id=a;
 -- Frozen global closes straddling the report window. Keep the ordinary
 -- payout and the independent early individual award in the same revision.
 DECLARE ev uuid; final_id uuid; actor uuid:='91000000-0000-4000-8000-000000000001';
   h text:=repeat('a',32); closed timestamptz;
 BEGIN
   FOREACH closed IN ARRAY ARRAY[hi-interval '24 hours 1 microsecond',hi-interval '1 microsecond',hi] LOOP
     ev:=gen_random_uuid(); final_id:=gen_random_uuid();
     INSERT INTO public.tournament_events(id,club_id,name) VALUES(ev,a,'TEST overlay');
     INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,live_status,event_id,phase)
       VALUES(final_id,a,'TEST prior close',hi-interval '12 days',150000,'finished',ev,'final');
     UPDATE public.tournament_events SET final_tournament_id=final_id WHERE id=ev;
     INSERT INTO public.multi_day_payout_finalizations_v1(event_id,club_id,final_tournament_id,
       request_id,actor_id,request_hash,rules_version,funding_revision,qualification_revision,payout_input_hash,
       direct_pool_vnd,transfer_pool_vnd,fee_vnd,recorded_overlay_vnd,unpaid_obligation_vnd,
       club_retained_tie_vnd,unallocated_pool_vnd,obligations,tie_batches,source_snapshot,receipt,finalized_at)
     VALUES(ev,a,final_id,gen_random_uuid(),actor,h,h,h,h,h,400000,300000,0,50000,750000,0,0,
       jsonb_build_array(jsonb_build_object('playerId',actor,'participationId',gen_random_uuid(),
         'totalVnd',750000,'paidVnd',0)),'[]','{}','{}',closed);
   END LOOP;
 END;
 -- Historical TEST receipts only. Real creation and re-entry run separately in archived-floor.
 DECLARE
   tour uuid:=gen_random_uuid(); guest uuid:=gen_random_uuid(); newcomer uuid:=gen_random_uuid(); extra_link uuid:=gen_random_uuid(); manual uuid:=gen_random_uuid();
   owner_a uuid:='91000000-0000-4000-8000-000000000001';
   link uuid:=gen_random_uuid(); till uuid:=gen_random_uuid(); first_entry uuid:=gen_random_uuid();
   second_flight uuid; target_tour uuid;
   reg uuid; stamp timestamptz; price jsonb; closed jsonb; final_report jsonb; expense uuid;
 BEGIN
   INSERT INTO auth.users(id) VALUES(guest),(manual),(newcomer);
   IF current_setting('vinpoker.test_prize',true)='multi' THEN
     WITH ev AS (
       INSERT INTO public.tournament_events(id,club_id,name) VALUES(gen_random_uuid(),a,'TEST individual') RETURNING id
     )
     INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,live_status,event_id,phase,flight_label)
       SELECT tour,a,'TEST prior fee receipts',hi-interval '5 hours',100000,'playing',ev.id,'flight','TEST A' FROM ev;
     second_flight:=gen_random_uuid();
     INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,live_status,event_id,phase,flight_label)
       SELECT second_flight,a,'TEST second flight',hi-interval '6 hours',100000,'playing',t.event_id,'flight','TEST B'
       FROM public.tournaments t WHERE t.id=tour AND t.club_id=a;
   ELSE
     INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,live_status)
       VALUES(tour,a,'TEST prior fee receipts',hi-interval '5 hours',100000,'playing');
   END IF;
   INSERT INTO public.assistant_links(id,club_id,actor,bot,chat,created_at,confirmed_at,revoked_at)
     VALUES(link,a,guest,721,967,hi-interval '27 hours',hi-interval '26 hours',hi-interval '1 hour'),
       (extra_link,a,newcomer,721,968,hi-interval '9 hours',hi-interval '8 hours',hi-interval '1 hour');
   PERFORM pg_temp.seed_owner_responses(a,link,extra_link,hi);
   INSERT INTO public.cashier_till_shifts(id,club_id,opening_cash,opened_by,opened_at,closed_by,
     closed_at,counted_cash,expected_cash,variance_cash)
     VALUES(till,a,0,owner_a,hi-interval '26 hours',owner_a,hi-interval '1 hour',
       CASE WHEN current_setting('vinpoker.test_refund',true)='on' THEN 568000 ELSE 468000 END,
       CASE WHEN current_setting('vinpoker.test_refund',true)='on' THEN 568000 ELSE 468000 END,0);
   FOR n IN 0..3 LOOP
     target_tour:=CASE WHEN n=1 AND second_flight IS NOT NULL THEN second_flight ELSE tour END;
     reg:=gen_random_uuid();
     stamp:=hi-CASE WHEN n=0 THEN interval '25 hours' ELSE (7-n)*interval '1 hour' END;
     price:='{"buy_in":100000,"rake":12000,"service_fee":5000,"platform_fee":0,"total_pay":117000}';
     IF n=2 THEN price:=price||jsonb_build_object('reentry',true,'source_entry_id',first_entry); END IF;
     INSERT INTO public.tournament_registrations(id,tournament_id,club_id,player_id,buy_in,total_pay,
       reference_code,status,created_at,committed_at,confirmed_at,cashier_paid_at,price_snapshot,source_entry_id)
     VALUES(reg,target_tour,a,CASE WHEN n=3 THEN manual WHEN n=1 THEN newcomer ELSE guest END,100000,117000,
       'TESTFEE'||n,'confirmed',stamp,stamp,stamp+interval '2 minutes',stamp+interval '2 minutes',
       price,CASE WHEN n=2 THEN first_entry END);
     IF n=0 THEN
       INSERT INTO public.tournament_entries(id,tournament_id,player_id,entry_no,status,registration_id)
         VALUES(first_entry,tour,guest,1,'busted',reg);
     END IF;
     IF n<>3 THEN
       INSERT INTO public.assistant_registration_quotes(binding,tournament_id,request_id,terms,
         expires_at,registration_id,confirmed_at)
       VALUES(CASE WHEN n=1 THEN extra_link ELSE link END,target_tour,n+1,jsonb_build_object('price',price),stamp+interval '3 minutes',reg,stamp+interval '1 second');
     END IF;
     INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,registration_id,shift_id,
       direction,method,purpose,amount,applied_amount,actor_id,idempotency_key,created_at)
     VALUES(a,target_tour,reg,till,'in','cash','buyin',117000,117000,owner_a,'TESTFEE'||n,stamp+interval '2 minutes');
   END LOOP;
   IF current_setting('vinpoker.test_refund',true)='on' THEN
     -- A fifth, fully refunded registration before the native close, split cash/bank.
     DECLARE refund uuid:=gen_random_uuid(); back uuid:=gen_random_uuid();
       bought timestamptz:=hi-interval '25 hours 45 minutes'; returned timestamptz:=bought+interval '1 hour';
     BEGIN
       INSERT INTO public.tournament_registrations(id,tournament_id,club_id,player_id,buy_in,total_pay,
         reference_code,status,created_at,committed_at,cashier_paid_at,price_snapshot)
       VALUES(back,tour,a,manual,100000,117000,'TESTFUNDREF','cancelled',bought,bought,bought,price);
       INSERT INTO public.cashier_refund_requests(id,club_id,tournament_id,registration_id,amount,status,
         reason,requested_by,requested_at,paid_at,paid_by)
       VALUES(refund,a,tour,back,117000,'paid','TEST prior return',owner_a,bought,returned,owner_a);
       INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,registration_id,shift_id,refund_id,
         direction,method,purpose,amount,applied_amount,actor_id,idempotency_key,created_at)
       VALUES(a,tour,back,till,NULL,'in','cash','buyin',117000,117000,owner_a,'TESTFUNDIN',bought),
         (a,tour,back,till,refund,'out','cash','refund',17000,17000,owner_a,'TESTFUNDOUT1',returned),
         (a,tour,back,NULL,refund,'out','bank','refund',100000,100000,owner_a,'TESTFUNDOUT2',returned);
     END;
   END IF;
   IF current_setting('vinpoker.test_prize',true)='on' THEN
     INSERT INTO public.tournament_entries(tournament_id,player_id,entry_no,status,registration_id,finished_place)
       SELECT tour,guest,2,'finished',id,1 FROM public.tournament_registrations
       WHERE tournament_id=tour AND club_id=a AND player_id=guest AND source_entry_id=first_entry;
     IF NOT FOUND THEN RAISE EXCEPTION 'missing TEST reentry'; END IF;
   END IF;
   -- Historical TEST order collected before this day and cancelled just before cutoff.
   -- The counter sale belongs to the club, but neither AI origin.
   DECLARE meal uuid:=gen_random_uuid(); quote uuid:=gen_random_uuid(); registered uuid;
     menu uuid:=gen_random_uuid(); second_menu uuid:=gen_random_uuid(); gift uuid:=gen_random_uuid(); counter_id uuid:=gen_random_uuid();
     paid timestamptz:=hi-interval '24 hours 30 minutes'; reversed timestamptz:=hi-interval '1 microsecond';
   BEGIN
     SELECT registration_id INTO STRICT registered FROM public.tournament_entries WHERE id=first_entry;
     INSERT INTO public.fnb_settings(club_id,fnb_in_club_net) VALUES(a,true)
       ON CONFLICT(club_id) DO UPDATE SET fnb_in_club_net=true;
     PERFORM floor_private.fnb_cash_event_gate_v1(a);
     INSERT INTO public.fnb_menu_items(id,club_id,name,price_vnd) VALUES(menu,a,'TEST cost only',45000),(second_menu,a,'TEST return only',25000);
     INSERT INTO public.fnb_orders(id,club_id,source,status,client_request_id,subtotal_vnd,cogs_vnd,paid_by,paid_at,created_at,is_comp)
     VALUES(meal,a,'counter','paid','assistant:'||quote::text,70000,40000,owner_a,paid,paid-interval '2 minutes',false),
       (counter_id,a,'counter','paid','TEST independent counter',45000,CASE WHEN current_setting('vinpoker.test_food_support',true)='on' THEN 50000 ELSE 8000 END,owner_a,hi-interval '1 hour',hi-interval '2 hours',false),
       (gift,a,'counter','paid','TEST complimentary',0,7000,owner_a,hi-interval '1 hour',hi-interval '2 hours',true);
     INSERT INTO public.fnb_order_items(order_id,club_id,menu_item_id,name_snapshot,qty,unit_cost_snapshot,line_status,shipped_at)
       VALUES(meal,a,menu,'TEST kept',1,30000,'shipped',paid+interval '1 minute'),
         (meal,a,second_menu,'TEST returned',1,10000,'cancelled',NULL),
         (counter_id,a,menu,'TEST counter',2,CASE WHEN current_setting('vinpoker.test_food_support',true)='on' THEN 24999.9 ELSE 3999.9 END,'paid',NULL),
         (gift,a,menu,'TEST comp',1,7000,'paid',NULL);
     INSERT INTO floor_private.fnb_paid_line_snapshot_v1(line_id,order_id,club_id,qty,unit_cost,ingredients)
       SELECT id,order_id,club_id,qty,unit_cost_snapshot,'[]' FROM public.fnb_order_items WHERE order_id IN (meal,counter_id,gift);
     UPDATE public.fnb_orders SET status='cancelled',cancelled_by=owner_a,cancelled_at=reversed WHERE id=meal;
     INSERT INTO public.assistant_fnb_quotes(id,binding,registration_id,request_id,destination,terms,expires_at,order_id,confirmed_at)
     VALUES(quote,link,registered,819,'{}','{"currency":"VND","method":"cash","total":70000}',paid,meal,paid-interval '3 minutes');
     INSERT INTO public.fnb_order_events(order_id,club_id,action,old_status,new_status,actor,created_at,metadata)
     VALUES(meal,a,'paid','pending','paid',owner_a,paid,'{}'),(meal,a,'cancelled','paid','cancelled',owner_a,reversed,
       '{"cancel_cost_version":1,"returned_cogs_vnd":10000}');
   END;
   -- Paid but waiting for a seat belongs to Finance only. Never merge unlike cohorts.
   BEGIN
     DECLARE waiting_player uuid:=gen_random_uuid();
     BEGIN
       INSERT INTO auth.users(id) VALUES(waiting_player);
       INSERT INTO public.tournament_registrations(tournament_id,club_id,player_id,buy_in,total_pay,
         reference_code,status,created_at,committed_at,cashier_paid_at,price_snapshot)
       VALUES(tour,a,waiting_player,100000,117000,'TESTWAIT','pending',stamp,stamp,stamp,price);
       snap:=public.assistant_digest_operating_projection(a,hi-interval '24 hours',hi);
       IF (snap#>'{sources,finance}' @> jsonb_build_array(jsonb_build_object('tour',tour,
         'buys',CASE WHEN second_flight IS NULL THEN 5 ELSE 4 END,'waiting',1,
         'rake',CASE WHEN second_flight IS NULL THEN 60000 ELSE 48000 END,
         'service',CASE WHEN second_flight IS NULL THEN 25000 ELSE 20000 END,'bot',NULL))) IS NOT TRUE
         OR snap#>>'{metrics,rake_paid_vnd,value}' IS DISTINCT FROM '48000'
       THEN RAISE EXCEPTION 'waiting seat included in matched cohort'; END IF;
       IF public.assistant_owner_tour_cohort(snap->'sources',snap->'metrics') IS DISTINCT FROM '{"review":true}'::jsonb
       THEN RAISE EXCEPTION 'pending seat in owner summary'; END IF;
       RAISE SQLSTATE 'Z0003';
     END;
   EXCEPTION WHEN SQLSTATE 'Z0003' THEN NULL;
   END;
   SET LOCAL ROLE authenticated;
   PERFORM set_config('request.jwt.claim.sub',owner_a::text,true);
   IF public.get_tour_revenue_buy_close_v1(tour)->>'status' IS DISTINCT FROM 'buy_open'
   THEN RAISE EXCEPTION 'unexpected close before owner action'; END IF;
   closed:=public.close_tournament_buy_v1(tour);
   final_report:=public.get_tour_revenue_buy_close_v1(tour);
   IF closed->>'status' IS DISTINCT FROM 'closed'
     OR final_report->>'registrationClosedAt' IS DISTINCT FROM closed->>'registrationClosedAt'
     OR (final_report @> CASE WHEN second_flight IS NOT NULL THEN
       '{"status":"final","canExport":true,"snapshot":{"paidBuys":3,"uniquePlayers":2,
       "rake":36000,"serviceFee":15000,"collected":351000,"unavailableBuys":0,"provisional":false}}'::jsonb
       ELSE '{"status":"final","canExport":true,"snapshot":{"paidBuys":4,"uniquePlayers":3,
       "rake":48000,"serviceFee":20000,"collected":468000,"unavailableBuys":0,"provisional":false}}'::jsonb END) IS NOT TRUE
   THEN RAISE EXCEPTION 'all-channel fee snapshot mismatch'; END IF;
   IF public.close_tournament_buy_v1(tour) IS DISTINCT FROM (closed||'{"status":"already_closed"}'::jsonb)
     OR public.get_tour_revenue_buy_close_v1(tour) IS DISTINCT FROM final_report
   THEN RAISE EXCEPTION 'closure replay changed snapshot'; END IF;
   expense:=(public.record_club_expense(a,'marketing',76000,hi-interval '24 hours',
     'TEST private note','paid','cash',tour,p_idempotency_key=>'test-marketing')->>'expense_id')::uuid;
   IF expense IS NULL OR (public.record_club_expense(a,'marketing',76000,hi-interval '24 hours',
       'TEST private note','paid','cash',tour,p_idempotency_key=>'test-marketing')
       @> jsonb_build_object('idempotent',true,'expense_id',expense)) IS NOT TRUE
   THEN RAISE EXCEPTION 'expense receipt replay'; END IF;
   PERFORM public.record_club_expense(a,'marketing',-5000,hi-interval '3 hours',
     p_payment_status=>'paid',p_payment_source=>'cash',p_tournament_id=>tour,p_adjusts_id=>expense);
   PERFORM public.record_club_expense(a,'marketing',71000,hi-interval '2 hours',
     p_payment_status=>'paid',p_payment_source=>'cash',p_tournament_id=>tour);
   PERFORM public.record_club_expense(a,'salary_topup',41000,hi-interval '90 minutes',
     p_payment_status=>'paid',p_payment_source=>'cash',p_tournament_id=>tour);
   PERFORM public.record_club_expense(a,'salary_topup',30000,hi-interval '60 minutes',
     p_payment_status=>'paid',p_payment_source=>'cash',p_tournament_id=>tour);
   -- Only the adjustment belongs to this business day. Preserve the old
   -- receipt reference without importing its amount or private note.
   expense:=(public.record_club_expense(a,'supplies',92000,hi-interval '49 hours',
     'TEST private root','unpaid',NULL,tour,p_idempotency_key=>'test-root-supplies')->>'expense_id')::uuid;
   IF expense IS NULL THEN RAISE EXCEPTION 'missing original expense'; END IF;
   expense:=(public.record_club_expense(a,'supplies',85000,hi-interval '25 hours',
     'TEST private prior','paid','cash',tour,p_adjusts_id=>expense,p_idempotency_key=>'test-prior-supplies')->>'expense_id')::uuid;
   PERFORM public.record_club_expense(a,'supplies',-3000,hi-interval '30 minutes',
     p_payment_status=>'paid',p_payment_source=>'cash',p_tournament_id=>tour,p_adjusts_id=>expense);
   PERFORM public.record_club_expense(a,'supplies',12000,hi-interval '1 second',p_tournament_id=>tour);
   PERFORM public.record_club_expense(a,'rent',900000,hi-interval '1 hour');
   PERFORM public.record_club_expense(a,'marketing',51000,hi,p_tournament_id=>tour);
   IF (SELECT count(*) FROM public.get_club_expenses(a,hi-interval '24 hours',hi+interval '1 second') s,
       LATERAL jsonb_array_elements(s->'rows'))<>9 THEN RAISE EXCEPTION 'expense setup'; END IF;
   RESET ROLE;
   IF current_setting('vinpoker.test_prize',true)='multi' THEN PERFORM pg_temp.seed_individual_prize(tour); END IF;
   -- Synthetic historical payments only. The saved sum differs from the display rate.
   DECLARE tbl uuid; sess uuid:=gen_random_uuid(); dealer uuid:=gen_random_uuid();
     att uuid:=gen_random_uuid(); t0 timestamptz:=hi-interval '4 hours'; t1 timestamptz:=hi-interval '3 hours';
     part jsonb; other_tbl uuid; other_sess uuid:=gen_random_uuid();
     pause_at timestamptz:=t0+interval '30 minutes'; resume_at timestamptz:=t0+interval '35 minutes';
     later uuid:=gen_random_uuid(); handoff timestamptz:=t0+interval '45 minutes';
     first_piece jsonb; middle_piece jsonb; last_piece jsonb;
   BEGIN
     SELECT g.id INTO STRICT tbl FROM public.game_tables g WHERE g.club_id=a AND NOT EXISTS(
       SELECT FROM public.table_sessions s WHERE s.game_table_id=g.id AND s.opened_at<t1 AND (s.closed_at IS NULL OR s.closed_at>t0))
       ORDER BY g.table_number,g.id LIMIT 1;
     SELECT g.id INTO STRICT other_tbl FROM public.game_tables g WHERE g.club_id=a AND g.id<>tbl AND NOT EXISTS(
       SELECT FROM public.table_sessions s WHERE s.game_table_id=g.id AND s.opened_at<t1 AND (s.closed_at IS NULL OR s.closed_at>t0))
       ORDER BY g.table_number,g.id LIMIT 1;
     INSERT INTO public.table_sessions(id,club_id,game_table_id,session_type,tournament_id,opened_at,closed_at)
       VALUES(sess,a,tbl,'tournament',tour,t0,pause_at),(other_sess,a,other_tbl,'tournament',tour,resume_at,t1);
     INSERT INTO public.dealers(id,club_id,full_name,status) VALUES(dealer,a,'TEST private dealer','active');
     INSERT INTO public.dealer_attendance(id,dealer_id,shift_date,status,current_state,check_in_time,check_out_time)
       VALUES(att,dealer,d,'checked_out','checked_out',t0,handoff),
         (later,dealer,d,'checked_out','checked_out',handoff,t1);
     INSERT INTO public.dealer_assignments(attendance_id,table_id,assigned_at,released_at,status,swing_due_at,dealer_id,club_id,table_session_id)
       VALUES(att,tbl,t0,pause_at,'completed',pause_at,dealer,a,sess),
         (att,other_tbl,resume_at,handoff,'completed',handoff,dealer,a,other_sess),
         (later,other_tbl,handoff,t1,'completed',t1,dealer,a,other_sess);
     part:=jsonb_build_object('attendance_id',att,'segment_start',t0,'segment_end',t1);
     first_piece:=part||jsonb_build_object('segment_end',pause_at);
     middle_piece:=part||jsonb_build_object('segment_start',resume_at,'segment_end',handoff);
     last_piece:=part||jsonb_build_object('attendance_id',later,'segment_start',handoff);
     INSERT INTO public.dealer_pt_wage_payments(dealer_id,club_id,amount_vnd,minutes_paid,hourly_rate_vnd_snapshot,
       covered_from,covered_to,paid_at,paid_by,created_by,idempotency_key,voided_at,accrual_policy_snapshot)
     SELECT dealer,a,71000+n,55,80000,t0,t1,CASE WHEN n=4 THEN hi ELSE t1+n*interval '1 minute' END,
       owner_a,owner_a,'test-pt-'||n,CASE WHEN n=1 THEN t1+interval '5 minutes' END,
       jsonb_build_object('rate_segments',CASE n
         WHEN 2 THEN jsonb_build_array(part||jsonb_build_object('segment_end',pause_at),
           part||jsonb_build_object('attendance_id',gen_random_uuid(),'segment_start',resume_at))
         WHEN 3 THEN jsonb_build_array(part||jsonb_build_object('segment_start','invalid'))
         WHEN 5 THEN jsonb_build_array(part||jsonb_build_object('segment_end',hi))
         WHEN 6 THEN jsonb_build_array(part) -- includes unassigned minutes
         WHEN 7 THEN jsonb_build_array(part||jsonb_build_object('segment_end',pause_at),
           part||jsonb_build_object('segment_end',pause_at))
         WHEN 8 THEN jsonb_build_array(part||jsonb_build_object('segment_end',pause_at),'{}'::jsonb)
         WHEN 9 THEN jsonb_build_array(first_piece,middle_piece,last_piece||jsonb_build_object('attendance_id',att))
         WHEN 10 THEN jsonb_build_array(first_piece,middle_piece,last_piece||jsonb_build_object('segment_end','bad'))
         WHEN 11 THEN jsonb_build_array(first_piece,last_piece||jsonb_build_object('segment_start',resume_at))
         WHEN 12 THEN jsonb_build_array(first_piece,middle_piece,last_piece,last_piece)
         ELSE jsonb_build_array(last_piece,first_piece,middle_piece) END)
       FROM generate_series(0,12) n;
     IF current_setting('vinpoker.test_prize',true)='on' THEN
       -- Deliberately equal to the outstanding amount of the unrelated prior tournament.
       UPDATE public.tournaments SET live_status='finished' WHERE id=tour AND club_id=a;
       INSERT INTO public.tournament_prizes(tournament_id,position,percentage,amount)
         VALUES(tour,1,100,400000);
       INSERT INTO public.tournament_payout_runs(tournament_id,status,entries_snapshot,buy_in_snapshot,prize_pool_snapshot,
         effective_floor,itm_percent,archetype,min_cash_x,rounding_unit,itm_places,source)
         VALUES(tour,'applied',4,100000,400000,0,25,'DAILY',1,1000,1,'close');
       IF public.assistant_digest_payout_due(a) IS DISTINCT FROM 3300000
         THEN RAISE EXCEPTION 'missing reentry prize before capture'; END IF;
     END IF;
     snap:=public.assistant_digest_operating_projection(a,hi-interval '24 hours',hi)->'sources';
     IF NOT EXISTS(SELECT FROM jsonb_array_elements(snap->'staff') x WHERE x->>'role'='dealer'
       AND x->'shifts' @> jsonb_build_array(att,later) AND jsonb_array_length(x->'shifts')=2)
       OR snap::text LIKE '%'||dealer::text||'%' OR snap::text LIKE '%TEST private%'
     THEN RAISE EXCEPTION 'dealer shifts not grouped or unnecessary identity'; END IF;
   END;
 END;
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,message_id,queued_at,finished_at)
 VALUES('422:71',a,951,'vi','[]',true,'accepted',71,hi-interval '1 minute',hi),
       ('423:72',b,951,'vi','[]',true,'accepted',72,hi-interval '2 minutes',hi-interval '1 minute');
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 BEGIN
   RESET ROLE;
   INSERT INTO public.assistant_marketing_choices(binding,revision,enabled,notice_version,decided_at)
     SELECT id,2,false,1,hi-interval '5 hours' FROM public.assistant_links WHERE club_id=a AND chat=967;
   INSERT INTO public.fnb_orders(club_id,source,status,client_request_id,subtotal_vnd,cogs_vnd,paid_at,created_at)
     VALUES(a,'counter','paid','TEST missing line evidence',10000,4000,hi-interval '1 hour',hi-interval '2 hours');
   SET LOCAL ROLE authenticated;
   snap:=public.assistant_owner_support(a,d);
   IF snap->'campaignRegistrations' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'withdrawal at registration cutoff'; END IF;
   IF snap ? 'foodSupport' OR snap ? 'foodMargins' OR snap#>'{foodCosts,net}' IS DISTINCT FROM 'null'::jsonb OR snap#>'{foodCosts,compNet}' IS DISTINCT FROM 'null'::jsonb
     OR (snap#>'{foodCosts,rows}' @> '[{"cost":null,"returned":null,"lines":[]}]') IS NOT TRUE
   THEN RAISE EXCEPTION 'missing lines treated as zero'; END IF;
   RAISE SQLSTATE 'Z0069';
 EXCEPTION WHEN SQLSTATE 'Z0069' THEN NULL; END;
 snap:=public.assistant_owner_support(a,d);
 IF jsonb_array_length(snap->'campaignRegistrations') IS DISTINCT FROM 1
   OR snap#>'{campaignRegistrations,0,orders}' IS DISTINCT FROM snap#>'{registrations,reentries}'
   OR has_function_privilege('authenticated','public.assistant_capture_campaign_registrations()','EXECUTE')
   OR has_function_privilege('service_role','public.assistant_claim_before_campaign_registrations(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'first response, same instant, registration scope or grants'; END IF;
 IF snap->'foodMargins' IS DISTINCT FROM jsonb_build_object('artifact',snap#>'{foodCosts,artifact}',
     'bot',jsonb_build_object('ids',jsonb_build_array(snap#>'{foodSales,sources,0,order}'),'revenue',-70000,'cost',-10000,'difference',-60000),
     'assisted','{"ids":[],"revenue":0,"cost":0,"difference":0}'::jsonb)
 THEN RAISE EXCEPTION 'bot cancellation margin, counter or comp leakage'; END IF;
 IF snap#>'{foodCosts,net}' IS DISTINCT FROM (CASE WHEN current_setting('vinpoker.test_food_support',true)='on' THEN '40000' ELSE '-2000' END)::jsonb OR snap#>'{foodCosts,compNet}' IS DISTINCT FROM '7000'::jsonb
 OR jsonb_array_length(snap#>'{foodCosts,rows}') IS DISTINCT FROM 3
 OR (snap#>'{foodCosts,rows}' @> '[{"sale":false,"cancel":true,"cost":40000,"returned":10000},{"comp":true,"cost":7000}]') IS NOT TRUE
 OR has_function_privilege('authenticated','public.assistant_capture_food_costs()','EXECUTE')
 THEN RAISE EXCEPTION 'frozen COGS, partial returns, rounding or comp isolation'; END IF;
 IF snap#>>'{foodSales,afterCancellations}' IS DISTINCT FROM '-70000'
 OR snap#>>'{foodSales,priorPeriodReversals}' IS DISTINCT FROM '70000'
 OR snap#>>'{assistedFoodSales,afterCancellations}' IS DISTINCT FROM '0'
 THEN RAISE EXCEPTION 'prior-day F&B attribution'; END IF;
 IF snap->'supportAccepted' IS DISTINCT FROM '["422:1"]'::jsonb OR snap ? 'telegramServed'
 -- The quality fixture's three replies finish the following day.
 OR snap#>'{activity,unconfirmed}' IS DISTINCT FROM '["422:71","731:1","731:2","731:3"]'::jsonb
 THEN RAISE EXCEPTION 'wrong prior support cohort'; END IF;
 DECLARE tour uuid; journal jsonb;
 BEGIN
   SELECT value::uuid INTO STRICT tour FROM jsonb_each_text(snap#>'{registrations,botTours}')
     WHERE key=snap#>>'{registrations,reentries,0}';
   IF has_function_privilege('anon','public.assistant_tour_expense_chain(uuid,date,integer,uuid,uuid)','EXECUTE')
     OR has_function_privilege('service_role','public.assistant_tour_expense_chain(uuid,date,integer,uuid,uuid)','EXECUTE')
   THEN RAISE EXCEPTION 'expense history grants'; END IF;
   -- A backdated entry points back into this day. Do not expose a partial history.
   DECLARE root_id uuid; prior_id uuid; change_id uuid;
   BEGIN
     root_id:=(public.record_club_expense(a,'supplies',18000,hi-interval '2 hours',
       p_payment_status=>'paid',p_payment_source=>'cash',p_tournament_id=>tour)->>'expense_id')::uuid;
     prior_id:=(public.record_club_expense(a,'supplies',-2500,hi-interval '25 hours',
       p_payment_status=>'paid',p_payment_source=>'cash',p_tournament_id=>tour,p_adjusts_id=>root_id)->>'expense_id')::uuid;
     change_id:=(public.record_club_expense(a,'supplies',-500,hi-interval '1 hour',
       p_payment_status=>'paid',p_payment_source=>'cash',p_tournament_id=>tour,p_adjusts_id=>prior_id)->>'expense_id')::uuid;
     IF root_id IS NULL OR prior_id IS NULL OR change_id IS NULL OR
       (public.assistant_tour_prior_expense(a,d,1,tour,change_id)->>'id')::uuid IS DISTINCT FROM prior_id
     THEN RAISE EXCEPTION 'backdated correction setup'; END IF;
     BEGIN
       PERFORM public.assistant_tour_expense_chain(a,d,1,tour,change_id);
       RAISE EXCEPTION 'partial chain accepted';
     EXCEPTION WHEN no_data_found THEN NULL; END;
     RAISE SQLSTATE 'Z0074';
   EXCEPTION WHEN SQLSTATE 'Z0074' THEN NULL; END;
   journal:=public.assistant_tour_table_hours(a,d,1,tour);
   IF journal->'openUs' IS DISTINCT FROM '3300000000'::jsonb OR journal->'coveredUs' IS DISTINCT FROM '3300000000'::jsonb
     OR jsonb_array_length(journal->'sessions') IS DISTINCT FROM 2 OR journal->'pending' IS DISTINCT FROM '[]'::jsonb
     OR journal::text LIKE '%private%' OR has_function_privilege('anon','public.assistant_tour_table_hours(uuid,date,integer,uuid)','EXECUTE')
     OR has_function_privilege('service_role','public.assistant_tour_table_hours(uuid,date,integer,uuid)','EXECUTE')
   THEN RAISE EXCEPTION 'table hours handoff or grants %, %, %',journal->'openUs',journal->'coveredUs',journal->'pending'; END IF;
   IF (SELECT sum((segment->>'us')::bigint) FROM jsonb_array_elements(journal->'sessions') s,
      jsonb_array_elements(s->'basis') segment WHERE segment->>'exclusive'='true') IS DISTINCT FROM 3300000000
      OR journal::text LIKE '%attendance_id%' OR journal::text LIKE '%dealer_id%'
   THEN RAISE EXCEPTION 'single event hours or identity'; END IF;
   DECLARE tbl uuid; extra uuid:=gen_random_uuid(); lo_ts timestamptz:=(snap->>'start')::timestamptz;
   BEGIN
     RESET ROLE;
     SELECT g.id INTO STRICT tbl FROM public.game_tables g WHERE g.club_id=a AND NOT EXISTS(
       SELECT FROM public.table_sessions s WHERE s.game_table_id=g.id AND s.opened_at<hi+interval '1 minute'
         AND (s.closed_at IS NULL OR s.closed_at>lo_ts-interval '5 minutes'))
       ORDER BY g.table_number,g.id LIMIT 1;
     INSERT INTO public.table_sessions(id,club_id,game_table_id,session_type,tournament_id,opened_at,closed_at)
       VALUES(extra,a,tbl,'tournament',tour,lo_ts-interval '5 minutes',lo_ts+interval '5 minutes'),
         (gen_random_uuid(),a,tbl,'tournament',tour,hi,hi+interval '1 minute');
     SET LOCAL ROLE authenticated;
     journal:=public.assistant_tour_table_hours(a,d,1,tour);
     IF journal->'openUs' IS DISTINCT FROM '3600000000'::jsonb OR journal->'coveredUs' IS DISTINCT FROM '3300000000'::jsonb
       OR jsonb_array_length(journal->'sessions') IS DISTINCT FROM 3
     THEN RAISE EXCEPTION 'day clipping or uncovered time'; END IF;
     RESET ROLE;
     UPDATE public.table_sessions SET closed_at=NULL WHERE id=extra;
     SET LOCAL ROLE authenticated;
     journal:=public.assistant_tour_table_hours(a,d,1,tour);
     IF journal#>>'{pending,0,reason}' IS DISTINCT FROM 'open' OR journal->>'openUs' IS NOT NULL OR journal->>'coveredUs' IS NOT NULL
     THEN RAISE EXCEPTION 'unfinished table contributed totals'; END IF;
     RAISE SQLSTATE 'Z0068';
   EXCEPTION WHEN SQLSTATE 'Z0068' THEN NULL; END;
   BEGIN
     RESET ROLE;
     UPDATE public.dealer_attendance SET check_out_time=check_out_time-interval '1 minute'
       WHERE id IN (SELECT x.attendance_id FROM public.dealer_assignments x JOIN public.table_sessions s
         ON s.id=x.table_session_id WHERE s.tournament_id=tour AND x.released_at=hi-interval '3 hours');
     SET LOCAL ROLE authenticated;
     journal:=public.assistant_tour_table_hours(a,d,1,tour);
     IF journal#>>'{pending,0,reason}' IS DISTINCT FROM 'conflict' OR journal->>'openUs' IS NOT NULL OR journal->>'coveredUs' IS NOT NULL
     THEN RAISE EXCEPTION 'assignment outside shift contributed totals'; END IF;
     RAISE SQLSTATE 'Z0068';
   EXCEPTION WHEN SQLSTATE 'Z0068' THEN NULL; END;
   journal:=public.assistant_tour_expenses(a,d,1,tour);
   IF journal ? 'categories' OR has_function_privilege('anon','public.assistant_tour_expense_groups(uuid,date,integer,uuid)','EXECUTE')
      OR has_function_privilege('service_role','public.assistant_tour_expense_groups(uuid,date,integer,uuid)','EXECUTE')
      OR public.assistant_tour_expense_groups(a,d,1,tour) IS DISTINCT FROM journal||'{"categories":{
        "marketing":{"count":3,"paid":142000,"unpaid":0},
        "salary_topup":{"count":2,"paid":71000,"unpaid":0},
        "supplies":{"count":2,"paid":-3000,"unpaid":12000}}}'::jsonb
   THEN RAISE EXCEPTION 'expense groups or original journal drift'; END IF;
   IF journal->>'ptPaid' IS DISTINCT FROM '71000' OR jsonb_array_length(journal->'ptReceipts') IS DISTINCT FROM 1
     OR journal#>>'{ptReceipts,0,amount}' IS DISTINCT FROM '71000'
     OR jsonb_array_length(journal#>'{ptReceipts,0,sessions}') IS DISTINCT FROM 2
   THEN RAISE EXCEPTION 'PT receipt attribution'; END IF;
   -- A second event in the unpaid gap invalidates attribution of the entire shift.
   DECLARE extra uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid(); first_work record;
   BEGIN
     RESET ROLE;
     SELECT x.* INTO STRICT first_work FROM public.dealer_assignments x
       WHERE (journal#>'{ptReceipts,0,sessions}') ? x.table_session_id::text ORDER BY assigned_at LIMIT 1;
     INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,live_status)
       VALUES(extra,a,'TEST other event',first_work.released_at,100000,'playing');
     INSERT INTO public.table_sessions(id,club_id,game_table_id,session_type,tournament_id,opened_at,closed_at)
       VALUES(sid,a,first_work.table_id,'tournament',extra,first_work.released_at,first_work.released_at+interval '5 minutes');
     INSERT INTO public.dealer_assignments(attendance_id,table_id,assigned_at,released_at,status,swing_due_at,dealer_id,club_id,table_session_id)
       VALUES(first_work.attendance_id,first_work.table_id,first_work.released_at,first_work.released_at+interval '5 minutes',
         'completed',first_work.released_at+interval '5 minutes',first_work.dealer_id,a,sid);
     SET LOCAL ROLE authenticated;
     IF public.assistant_tour_expenses(a,d,1,tour)->'ptReceipts' IS DISTINCT FROM '[]'::jsonb
     THEN RAISE EXCEPTION 'shared shift attributed'; END IF;
     DECLARE mixed jsonb:=public.assistant_tour_table_hours(a,d,1,tour);
     BEGIN
       IF mixed->'coveredUs' IS DISTINCT FROM '3300000000'::jsonb
         OR (SELECT sum((segment->>'us')::bigint) FROM jsonb_array_elements(mixed->'sessions') s,
           jsonb_array_elements(s->'basis') segment WHERE segment->>'exclusive'='false') IS DISTINCT FROM 2400000000
         OR (SELECT sum((segment->>'us')::bigint) FROM jsonb_array_elements(mixed->'sessions') s,
           jsonb_array_elements(s->'basis') segment WHERE segment->>'exclusive'='true') IS DISTINCT FROM 900000000
         OR mixed::text LIKE '%'||sid::text||'%' OR mixed::text LIKE '%'||extra::text||'%'
         OR mixed-'asOf' IS DISTINCT FROM public.assistant_tour_table_hours(a,d,1,tour)-'asOf'
       THEN RAISE EXCEPTION 'shared shift coverage %, pending %, sessions %',mixed->'coveredUs',
           jsonb_array_length(mixed->'pending'),jsonb_array_length(mixed->'sessions'); END IF;
     END;
     RAISE SQLSTATE 'Z0002';
   EXCEPTION WHEN SQLSTATE 'Z0002' THEN NULL;
   END;
   -- Reject attribution after a correction. Roll back only this synthetic change.
   BEGIN
     RESET ROLE;
     INSERT INTO public.dealer_assignment_corrections(club_id,affected_table_ids,affected_attendance_ids,
       affected_dealer_ids,effective_at,reason,before_snapshot,after_snapshot,diff)
     SELECT a,ARRAY[x.table_id],ARRAY[x.attendance_id],ARRAY[x.dealer_id],x.assigned_at,
       'TEST corrected shift','{}','{}','{}' FROM public.dealer_assignments x
       WHERE (journal#>'{ptReceipts,0,sessions}') ? x.table_session_id::text
       ORDER BY x.assigned_at DESC LIMIT 1;
     SET LOCAL ROLE authenticated;
     IF NOT (public.assistant_tour_expenses(a,d,1,tour) @> '{"ptPaid":null,"ptReceipts":[]}'::jsonb)
     THEN RAISE EXCEPTION 'corrected shift attributed'; END IF;
     RAISE SQLSTATE 'Z0001';
   EXCEPTION WHEN SQLSTATE 'Z0001' THEN NULL;
   END;
   IF journal->>'paid' IS DISTINCT FROM '210000' OR journal->>'unpaid' IS DISTINCT FROM '12000'
     OR jsonb_array_length(journal->'rows')<>7 OR journal::text LIKE '%TEST private%'
     OR journal#>>'{rows,3,category}' IS DISTINCT FROM 'salary_topup'
     OR journal#>>'{rows,4,category}' IS DISTINCT FROM 'salary_topup'
     OR journal#>>'{rows,5,amount}' IS DISTINCT FROM '-3000' OR journal#>>'{rows,5,adjusts}' IS NULL
     OR EXISTS(SELECT FROM jsonb_array_elements(journal->'rows') r WHERE r->>'id'=journal#>>'{rows,5,adjusts}')
     OR journal#>>'{rows,1,adjusts}' IS DISTINCT FROM journal#>>'{rows,0,id}'
   THEN RAISE EXCEPTION 'expense attribution'; END IF;
   BEGIN PERFORM public.assistant_tour_expense_groups(a,d,2,tour); RAISE EXCEPTION 'grouped unknown revision';
   EXCEPTION WHEN no_data_found THEN NULL; END;
   BEGIN PERFORM public.assistant_tour_expenses(a,d,2,tour); RAISE EXCEPTION 'unknown revision';
   EXCEPTION WHEN no_data_found THEN NULL; END;
   BEGIN PERFORM public.assistant_tour_expenses(a,d,1,gen_random_uuid()); RAISE EXCEPTION 'unknown tour';
   EXCEPTION WHEN no_data_found THEN NULL; END;
   PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
   BEGIN PERFORM public.assistant_tour_expenses(a,d,1,tour); RAISE EXCEPTION 'cashier read owner journal';
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END;
 RESET ROLE;
 DECLARE revenue jsonb:=public.assistant_owner_food_revenue(snap); actor_name text;
 BEGIN
   FOREACH actor_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
     IF has_function_privilege(actor_name,'public.assistant_owner_food_margin(uuid,date,integer,jsonb)','EXECUTE')
       OR has_function_privilege(actor_name,'public.assistant_claim_before_food_margin(uuid,bigint)','EXECUTE')
       OR has_function_privilege(actor_name,'public.assistant_owner_claim(uuid,bigint)','EXECUTE')<>(actor_name='service_role')
     THEN RAISE EXCEPTION 'unexpected owner margin grant'; END IF;
   END LOOP;
   IF public.assistant_owner_food_margin(a,d,1,revenue) IS DISTINCT FROM
     '{"bot":{"cost":-10000,"difference":-60000},"assisted":{"cost":0,"difference":0}}'::jsonb
     OR public.assistant_owner_food_margin(b,d,1,revenue) IS NOT NULL
     OR public.assistant_owner_food_margin(a,d,2,revenue) IS NOT NULL
     OR public.assistant_owner_food_margin(a,d,1,jsonb_set(revenue,'{bot}','0')) IS NOT NULL
   THEN RAISE EXCEPTION 'wrong delivery scope, aggregate or receipts'; END IF;
   UPDATE public.assistant_daily_optins SET digest_v2_enabled=false WHERE club_id=a;
   IF NOT FOUND OR public.assistant_owner_food_margin(a,d,1,revenue) IS NOT NULL
   THEN RAISE EXCEPTION 'margin despite V2 opt-out'; END IF;
   RAISE SQLSTATE 'Z0071';
 EXCEPTION WHEN SQLSTATE 'Z0071' THEN NULL; END;
 IF (SELECT public.assistant_owner_tour_cohort(operating_sources,digest_v2#>'{content_payload,metrics}')
     FROM public.assistant_owner_support_days WHERE club_id=a AND business_day=d AND revision=1)
    IS DISTINCT FROM '{"guests":2,"registrations":3,"attended":1}'::jsonb
 THEN RAISE EXCEPTION 'prior registration or manual in wrong owner cohort'; END IF;
 IF current_setting('vinpoker.test_prize',true)='on' THEN
   DECLARE target uuid; run_id uuid; frozen jsonb;
   BEGIN
     SELECT r.tournament_id,r.id INTO STRICT target,run_id FROM public.tournament_payout_runs r
       JOIN public.tournament_registrations tr ON tr.tournament_id=r.tournament_id
       WHERE tr.club_id=a AND tr.reference_code='TESTFEE2' AND r.status='applied';
     SELECT payout_sources INTO STRICT frozen FROM public.assistant_owner_support_days
       WHERE club_id=a AND business_day=d AND revision=1;
     IF frozen->>'total' IS DISTINCT FROM '3300000' OR (frozen->'rows' @>
       jsonb_build_array(jsonb_build_object('tour',target,'basis','ordinary','run',run_id,'due',400000))) IS NOT TRUE
       THEN RAISE EXCEPTION 'missing frozen prize'; END IF;
     INSERT INTO public.tournament_prize_payments(tournament_id,club_id,finished_place,prize_amount,status)
       VALUES(target,a,1,400000,'paid');
     IF public.assistant_digest_payout_due(a) IS DISTINCT FROM 2900000 OR
       (SELECT payout_sources FROM public.assistant_owner_support_days
        WHERE club_id=a AND business_day=d AND revision=1) IS DISTINCT FROM frozen
       THEN RAISE EXCEPTION 'payment did not preserve frozen revision'; END IF;
   END;
 END IF;
END $$;
SELECT business_day FROM public.assistant_owner_support_days
 WHERE club_id='92000000-0000-4000-8000-000000000001' AND report->'supportAccepted'='["422:1"]'::jsonb;
COMMIT;
