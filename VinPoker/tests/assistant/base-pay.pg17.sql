-- Local synthetic time and expense corrections only. No payroll close or external payment.
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 d date; lo timestamptz; period_day date; period uuid:=gen_random_uuid(); dealer uuid:=gen_random_uuid();
 att uuid:=gen_random_uuid(); sess uuid:=gen_random_uuid(); tbl uuid; tour uuid; proof jsonb;
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
 THEN RAISE EXCEPTION 'isolated archive required'; END IF;
 SELECT business_day,(report->>'start')::timestamptz INTO STRICT d,lo FROM public.assistant_owner_support_days
 WHERE club_id=a AND revision=1 AND report->'supportAccepted'='["422:1"]'::jsonb;
 SELECT tournament_id INTO STRICT tour FROM public.tournament_registrations WHERE club_id=a AND reference_code='TESTFEE2';
 period_day:=((lo+interval '4 hours') AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
 SELECT g.id INTO STRICT tbl FROM public.game_tables g WHERE g.club_id=a AND NOT EXISTS(
   SELECT FROM public.table_sessions s WHERE s.game_table_id=g.id AND s.opened_at<lo+interval '3 hours'
     AND (s.closed_at IS NULL OR s.closed_at>lo+interval '2 hours')) ORDER BY g.id LIMIT 1;
 INSERT INTO public.dealers(id,club_id,full_name,status) VALUES(dealer,a,'TEST salary','active');
 INSERT INTO public.dealer_attendance(id,dealer_id,shift_date,status,current_state,check_in_time,check_out_time)
 VALUES(gen_random_uuid(),dealer,d-1,'checked_out','checked_out',lo-interval '1 hour',lo+interval '1 hour'),
       (att,dealer,d,'checked_out','checked_out',lo+interval '2 hours',lo+interval '3 hours');
 INSERT INTO public.table_sessions(id,club_id,game_table_id,session_type,tournament_id,opened_at,closed_at)
 VALUES(sess,a,tbl,'tournament',tour,lo+interval '2 hours',lo+interval '150 minutes');
 INSERT INTO public.dealer_assignments(attendance_id,table_id,assigned_at,released_at,status,swing_due_at,dealer_id,club_id,table_session_id)
 VALUES(att,tbl,lo+interval '2 hours',lo+interval '150 minutes','completed',lo+interval '150 minutes',dealer,a,sess);
 INSERT INTO public.payroll_periods(id,club_id,period_year,period_month,period_start,period_end,status,locked_at)
 VALUES(period,a,extract(year FROM period_day),extract(month FROM period_day),period_day-1,period_day,'locked',now());
 INSERT INTO public.dealer_payroll(dealer_id,club_id,period_id,employment_type,base_salary_vnd,total_shifts,total_hours,net_pay_vnd)
 VALUES(dealer,a,period,'full_time',180001,2,3,195001);
 IF has_function_privilege('anon','public.assistant_day_base_pay(uuid,date,integer)','EXECUTE')
   OR has_function_privilege('service_role','public.assistant_day_base_pay(uuid,date,integer)','EXECUTE')
 THEN RAISE EXCEPTION 'unexpected grants'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 proof:=public.assistant_day_base_pay(a,d,1);
 IF (proof @> '{"pending":0,"rows":[{"base":180001,"dayAmount":120001,"unassigned":90001,"periodUs":10800000000,
   "dayUs":7200000000,"unassignedUs":5400000000,"items":[{"amount":30000,"us":1800000000}]}]}') IS NOT TRUE
   OR proof#>>'{rows,0,items,0,tour}' IS DISTINCT FROM tour::text OR proof#>>'{rows,0,items,0,session}' IS DISTINCT FROM sess::text
   OR proof::text LIKE '%'||dealer::text||'%' OR proof::text LIKE '%TEST salary%'
   OR proof-'asOf' IS DISTINCT FROM public.assistant_day_base_pay(a,d,1)-'asOf'
 THEN RAISE EXCEPTION 'base pay allocation, pending %, amount %, unassigned %',proof->'pending',proof#>'{rows,0,dayAmount}',proof#>'{rows,0,unassigned}'; END IF;
 BEGIN PERFORM public.assistant_day_base_pay(a,d,99); RAISE EXCEPTION 'unknown revision accepted';
 EXCEPTION WHEN no_data_found THEN NULL; END;
 BEGIN
   RESET ROLE;
   UPDATE public.dealer_attendance SET check_out_time=check_out_time-interval '1 minute' WHERE id=att;
   SET LOCAL ROLE authenticated;
   IF (public.assistant_day_base_pay(a,d,1)->'rows') IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'hours drift'; END IF;
   RAISE SQLSTATE 'Z0088';
 EXCEPTION WHEN SQLSTATE 'Z0088' THEN NULL; END;
 -- Keep two original receipts. Only the adjusted 41,000 root now matches the allocation.
 DECLARE root uuid; other uuid; correction uuid; journal jsonb; cutoff timestamptz;
 BEGIN
   cutoff:=lo+interval '24 hours';
   journal:=public.assistant_tour_expense_groups(a,d,1,tour);
   SELECT (r->>'id')::uuid INTO STRICT root FROM jsonb_array_elements(journal->'rows') r
     WHERE r->>'category'='salary_topup' AND r->>'amount'='41000';
   SELECT (r->>'id')::uuid INTO STRICT other FROM jsonb_array_elements(journal->'rows') r
     WHERE r->>'category'='salary_topup' AND r->>'amount'='30000';
   correction:=(public.record_club_expense(a,'salary_topup',-13000,cutoff-interval '45 minutes',
     p_payment_status=>'paid',p_payment_source=>'cash',p_tournament_id=>tour,p_adjusts_id=>root)->>'expense_id')::uuid;
   PERFORM public.record_club_expense(a,'salary_topup',2000,cutoff-interval '40 minutes',
     p_payment_status=>'paid',p_payment_source=>'cash',p_tournament_id=>tour,p_adjusts_id=>correction);
   PERFORM public.record_club_expense(a,'salary_topup',-1000,cutoff-interval '35 minutes',
     p_payment_status=>'paid',p_payment_source=>'cash',p_tournament_id=>tour,p_adjusts_id=>other);
   PERFORM public.record_club_expense(a,'salary_topup',5000,cutoff-interval '25 minutes',
     p_payment_status=>'unpaid',p_tournament_id=>tour,p_adjusts_id=>root);
   journal:=public.assistant_tour_expense_groups(a,d,1,tour);
   IF correction IS NULL OR (journal @> '{"paid":198000,"unpaid":17000,
     "categories":{"salary_topup":{"count":6,"paid":59000,"unpaid":5000}}}') IS NOT TRUE
     OR proof-'asOf' IS DISTINCT FROM public.assistant_day_base_pay(a,d,1)-'asOf'
   THEN RAISE EXCEPTION 'adjusted expense totals or salary allocation changed'; END IF;
 END;
END $$;
COMMIT;
