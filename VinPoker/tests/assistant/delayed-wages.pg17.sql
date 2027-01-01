-- Payment one business day after the assignment. No assignment on payment day.
BEGIN;
DO $$
DECLARE v public.assistant_wage_reviews; a uuid; d date; t uuid:=gen_random_uuid(); cutoff timestamptz;
 guest uuid:=gen_random_uuid(); link uuid:=gen_random_uuid(); reg uuid:=gen_random_uuid();
 dealer uuid:=gen_random_uuid(); att uuid:=gen_random_uuid(); tbl uuid:=gen_random_uuid(); sess uuid:=gen_random_uuid();
 payment uuid:=gen_random_uuid(); lo timestamptz; hi timestamptz; paid timestamptz; parts jsonb;
 snapshot jsonb; result jsonb; restored boolean:=coalesce(current_setting('fixture.before_delayed',true)='yes',false);
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
   OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
   OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
   OR (SELECT count(*) FROM public.clubs)<>2 THEN RAISE EXCEPTION 'isolated archive required'; END IF;
 SELECT * INTO STRICT v FROM public.assistant_wage_reviews WHERE version=3;
 a:=v.club_id; d:=v.business_day-3;
 SELECT (d+time '06:00') AT TIME ZONE timezone INTO STRICT cutoff FROM public.club_settings WHERE club_id=a;
 lo:=cutoff-interval '3 hours'; hi:=lo+interval '1 hour'; paid:=cutoff+interval '30 minutes';
 INSERT INTO auth.users(id) VALUES(guest);
 INSERT INTO public.assistant_links(id,club_id,actor,bot,chat,created_at,confirmed_at)
 VALUES(link,a,guest,721,981,lo-interval '2 hours',lo-interval '90 minutes');
 INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,live_status)
 VALUES(t,a,'TEST late receipt',lo-interval '1 hour',100000,'playing');
 INSERT INTO public.tournament_registrations(id,tournament_id,club_id,player_id,buy_in,total_pay,reference_code,status,
   created_at,committed_at,confirmed_at,cashier_paid_at)
 VALUES(reg,t,a,guest,100000,100000,'TESTDELAY','confirmed',cutoff,cutoff,cutoff+interval '5 minutes',cutoff+interval '5 minutes');
 INSERT INTO public.assistant_registration_quotes(binding,tournament_id,request_id,terms,expires_at,registration_id,confirmed_at)
 VALUES(link,t,981,'{}',cutoff+interval '3 minutes',reg,cutoff+interval '1 second');
 INSERT INTO public.game_tables(id,club_id,table_name,status) VALUES(tbl,a,'TEST late table','active');
 INSERT INTO public.dealers(id,club_id,full_name,status) VALUES(dealer,a,'TEST late','active');
 INSERT INTO public.dealer_attendance(id,dealer_id,shift_date,status,current_state,check_in_time,check_out_time)
 VALUES(att,dealer,d-1,'checked_out','checked_out',lo,hi);
 INSERT INTO public.table_sessions(id,club_id,game_table_id,session_type,tournament_id,opened_at,closed_at)
 VALUES(sess,a,tbl,'tournament',t,lo,hi);
 INSERT INTO public.dealer_assignments(attendance_id,table_id,assigned_at,released_at,status,swing_due_at,dealer_id,club_id,table_session_id)
 VALUES(att,tbl,lo,hi,'completed',hi,dealer,a,sess);
 parts:=jsonb_build_object('rate_segments',jsonb_build_array(jsonb_build_object('attendance_id',att,'segment_start',lo,'segment_end',hi)));
 PERFORM set_config('request.jwt.claim.sub',v.actor::text,true);
 SET LOCAL ROLE authenticated;
 PERFORM public.assistant_owner_support(a,d-1);
 snapshot:=public.assistant_owner_support(a,d);
 IF snapshot#>>ARRAY['registrations','botTours',reg::text] IS DISTINCT FROM t::text THEN RAISE EXCEPTION 'missing registration'; END IF;
 RESET ROLE;
 -- Another matching payment exactly at the exclusive boundary must not be picked up.
 INSERT INTO public.dealer_pt_wage_payments(dealer_id,club_id,amount_vnd,minutes_paid,hourly_rate_vnd_snapshot,
   covered_from,covered_to,paid_at,paid_by,created_by,idempotency_key,accrual_policy_snapshot)
 VALUES(dealer,a,70000,60,80000,lo,hi,(snapshot->>'endExclusive')::timestamptz,v.actor,v.actor,'test-after-cutoff',parts);
 SET LOCAL ROLE authenticated;
 result:=public.assistant_tour_dealer_days(a,d,1,t);
 IF result->'subtotal' IS DISTINCT FROM 'null'::jsonb OR result->'receipts' IS DISTINCT FROM '[]'::jsonb
 THEN RAISE EXCEPTION 'early recognition'; END IF;
 RESET ROLE;
 INSERT INTO public.dealer_pt_wage_payments(id,dealer_id,club_id,amount_vnd,minutes_paid,hourly_rate_vnd_snapshot,
   covered_from,covered_to,paid_at,paid_by,created_by,idempotency_key,accrual_policy_snapshot)
 VALUES(payment,dealer,a,71000,60,80000,lo,hi,paid,v.actor,v.actor,'test-delayed',parts);
 SET LOCAL ROLE authenticated;
 result:=public.assistant_tour_dealer_days(a,d,1,t);
 IF restored THEN
   IF result->'subtotal' IS DISTINCT FROM 'null'::jsonb OR result->'receipts' IS DISTINCT FROM '[]'::jsonb
   THEN RAISE EXCEPTION 'delayed payment rollback'; END IF;
 ELSIF result->>'subtotal' IS DISTINCT FROM '71000' OR jsonb_array_length(result->'receipts')<>1
   OR result#>>'{receipts,0,id}' IS DISTINCT FROM payment::text OR result#>>'{receipts,0,day}' IS DISTINCT FROM d::text
   OR result#>>'{base,days,1,day}' IS DISTINCT FROM d::text OR result#>>'{base,days,0,day}' IS DISTINCT FROM (d-1)::text
   OR result IS DISTINCT FROM public.assistant_tour_dealer_days(a,d,1,t)
   OR public.assistant_tour_expenses(a,d,1,t)->'ptReceipts' IS DISTINCT FROM '[]'::jsonb
 THEN RAISE EXCEPTION 'wrong delayed payment'; END IF;
 PERFORM set_config('fixture.late_proof',jsonb_build_object('report',snapshot,'result',result)::text,true);
END $$;
SELECT current_setting('fixture.late_proof');
ROLLBACK;
