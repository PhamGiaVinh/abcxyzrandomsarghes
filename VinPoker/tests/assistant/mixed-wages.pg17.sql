-- Append a TEST-only dealer after the regular checks, then roll back all fixtures.
BEGIN;
DO $$
DECLARE v public.assistant_wage_reviews; a uuid; d date; t uuid; lo timestamptz; mid timestamptz; hi timestamptz;
 dealer uuid:=gen_random_uuid(); att uuid:=gen_random_uuid(); tbl uuid:=gen_random_uuid();
 sess uuid:=gen_random_uuid(); second_session uuid:=gen_random_uuid(); payment uuid:=gen_random_uuid();
 parts jsonb; report jsonb; mode text:=current_setting('fixture.pt_window',true);
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
   OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
   OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
   OR (SELECT count(*) FROM public.clubs)<>2 THEN RAISE EXCEPTION 'isolated archive required'; END IF;
 SELECT * INTO STRICT v FROM public.assistant_wage_reviews WHERE version=3;
 a:=v.club_id; d:=v.business_day; t:=v.tournament_id;
 SELECT (report_day.report->>'start')::timestamptz+interval '8 hours' INTO STRICT lo
 FROM public.assistant_owner_support_days report_day WHERE club_id=a AND business_day=d AND revision=1;
 IF mode IN ('overnight','restored') THEN lo:=lo-interval '8 hours 30 minutes'; END IF;
 mid:=lo+interval '20 minutes'; hi:=lo+interval '1 hour';
 INSERT INTO public.game_tables(id,club_id,table_name,status) VALUES(tbl,a,'TEST part time','active');
 INSERT INTO public.dealers(id,club_id,full_name,status) VALUES(dealer,a,'TEST part time','active');
 INSERT INTO public.dealer_attendance(id,dealer_id,shift_date,status,current_state,check_in_time,check_out_time)
 VALUES(att,dealer,d,'checked_out','checked_out',lo,hi);
 INSERT INTO public.table_sessions(id,club_id,game_table_id,session_type,tournament_id,opened_at,closed_at)
 VALUES(sess,a,tbl,'tournament',t,lo,mid),(second_session,a,tbl,'tournament',t,mid,hi);
 INSERT INTO public.dealer_assignments(attendance_id,table_id,assigned_at,released_at,status,swing_due_at,dealer_id,club_id,table_session_id)
 VALUES(att,tbl,lo,mid,'completed',mid,dealer,a,sess),(att,tbl,mid,hi,'completed',hi,dealer,a,second_session);
 PERFORM set_config('request.jwt.claim.sub',v.actor::text,true);
 SET LOCAL ROLE authenticated;
 IF public.assistant_tour_dealer_days(a,d,1,t)->'subtotal' IS DISTINCT FROM 'null'::jsonb
 THEN RAISE EXCEPTION 'missing paid segments'; END IF;
 RESET ROLE;
 parts:=jsonb_build_object('attendance_id',att,'segment_start',lo,'segment_end',hi);
 BEGIN
   INSERT INTO public.dealer_pt_wage_payments(dealer_id,club_id,amount_vnd,minutes_paid,hourly_rate_vnd_snapshot,
     covered_from,covered_to,paid_at,paid_by,created_by,idempotency_key,accrual_policy_snapshot)
   VALUES(dealer,a,71000,59,80000,lo,hi,hi,v.actor,v.actor,'test-mix-gap',
     jsonb_build_object('rate_segments',jsonb_build_array(parts||jsonb_build_object('segment_end',hi-interval '1 minute'))));
   SET LOCAL ROLE authenticated;
   report:=public.assistant_tour_dealer_days(a,d,1,t);
   IF report->'subtotal' IS DISTINCT FROM 'null'::jsonb OR report->>'partTimeAssignments' IS DISTINCT FROM
     (CASE WHEN mode='restored' THEN '0' ELSE '1' END)
   THEN RAISE EXCEPTION 'partial shift counted'; END IF;
   RAISE SQLSTATE 'Z0112';
 EXCEPTION WHEN SQLSTATE 'Z0112' THEN NULL;
 END;
 INSERT INTO public.dealer_pt_wage_payments(id,dealer_id,club_id,amount_vnd,minutes_paid,hourly_rate_vnd_snapshot,
   covered_from,covered_to,paid_at,paid_by,created_by,idempotency_key,accrual_policy_snapshot)
 VALUES(payment,dealer,a,71000,60,80000,lo,hi,hi,v.actor,v.actor,'test-mix',
   jsonb_build_object('rate_segments',jsonb_build_array(parts)));
 SET LOCAL ROLE authenticated;
 report:=public.assistant_tour_dealer_days(a,d,1,t);
 IF mode='restored' THEN
   IF report->'receipts' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'rollback still attributes overnight'; END IF;
   PERFORM set_config('fixture.mixed_wages',report::text,true);
   RETURN;
 END IF;
 IF mode='overnight' AND (report#>>'{receipts,0,day}' IS DISTINCT FROM d::text
   OR public.assistant_tour_expenses(a,d,1,t)->'ptReceipts' IS DISTINCT FROM '[]'::jsonb)
 THEN RAISE EXCEPTION 'overnight receipt duplicated in daily costs'; END IF;
 IF (report @> '{"base":{"amount":null,"assignments":3,"verified":1},"partTimeAssignments":2,"conflict":false,"subtotal":"161000"}') IS NOT TRUE
 OR jsonb_array_length(report->'receipts')<>1 OR report#>>'{receipts,0,id}'<>payment::text
 OR jsonb_array_length(report#>'{receipts,0,assignments}')<>2
 OR report IS DISTINCT FROM public.assistant_tour_dealer_days(a,d,1,t)
 THEN RAISE EXCEPTION 'mixed source calculation'; END IF;
 PERFORM set_config('fixture.mixed_wages',report::text,true);
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN PERFORM public.assistant_tour_dealer_days(a,d,1,t); RAISE EXCEPTION 'wrong Owner';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 PERFORM set_config('request.jwt.claim.sub',v.actor::text,true);
 INSERT INTO public.dealer_pt_wage_payments(dealer_id,club_id,amount_vnd,minutes_paid,hourly_rate_vnd_snapshot,
   covered_from,covered_to,paid_at,paid_by,created_by,idempotency_key,accrual_policy_snapshot)
 VALUES(dealer,a,70000,60,80000,lo,hi,hi,v.actor,v.actor,'test-mix-overlap',
   jsonb_build_object('rate_segments',jsonb_build_array(parts)));
 SET LOCAL ROLE authenticated;
 report:=public.assistant_tour_dealer_days(a,d,1,t);
 IF report->'subtotal' IS DISTINCT FROM 'null'::jsonb OR report->'conflict' IS DISTINCT FROM 'true'::jsonb
 THEN RAISE EXCEPTION 'duplicate coverage counted'; END IF;
END $$;
SELECT current_setting('fixture.mixed_wages');
ROLLBACK;
