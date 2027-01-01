-- Only on the two-club archive after simulated Owner delivery.
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; b uuid:='92000000-0000-4000-8000-000000000002';
 d date; cutoff timestamptz; pd date; tour uuid; dealer uuid:=gen_random_uuid();
 att uuid:=gen_random_uuid(); sess uuid:=gen_random_uuid(); tbl uuid:=gen_random_uuid(); period uuid:=gen_random_uuid();
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
   OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
   OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
   OR (SELECT count(*) FROM public.clubs)<>2 THEN RAISE EXCEPTION 'isolated archive required'; END IF;
 SELECT business_day-1,(report->>'start')::timestamptz-interval '24 hours'
 INTO STRICT d,cutoff FROM public.assistant_owner_support_days WHERE club_id=a AND revision=1;
 SELECT tournament_id INTO STRICT tour FROM public.tournament_registrations WHERE club_id=a AND reference_code='TESTMARGIN';
 INSERT INTO public.assistant_registration_quotes(binding,tournament_id,request_id,terms,expires_at,registration_id,confirmed_at)
 SELECT l.id,tour,821,'{}',t.committed_at+interval '3 minutes',t.id,t.committed_at+interval '1 second'
 FROM public.tournament_registrations t JOIN public.assistant_links l ON l.actor=t.player_id AND l.club_id=t.club_id
 WHERE t.club_id=a AND t.reference_code='TESTMARGIN';
 pd:=(cutoff AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
 INSERT INTO public.game_tables(id,club_id,table_name,status) VALUES(tbl,a,'TEST allocation','active');
 INSERT INTO public.dealers(id,club_id,full_name,status) VALUES(dealer,a,'TEST allocation','active');
 INSERT INTO public.dealer_attendance(id,dealer_id,shift_date,status,current_state,check_in_time,check_out_time)
 VALUES(att,dealer,d,'checked_out','checked_out',cutoff-interval '1 hour',cutoff+interval '2 hours');
 INSERT INTO public.table_sessions(id,club_id,game_table_id,session_type,tournament_id,opened_at,closed_at)
 VALUES(sess,a,tbl,'tournament',tour,cutoff-interval '30 minutes',cutoff+interval '1 hour');
 INSERT INTO public.dealer_assignments(attendance_id,table_id,assigned_at,released_at,status,swing_due_at,dealer_id,club_id,table_session_id)
 VALUES(att,tbl,cutoff-interval '30 minutes',cutoff+interval '1 hour','completed',cutoff+interval '1 hour',dealer,a,sess);
 INSERT INTO public.payroll_periods(id,club_id,period_year,period_month,period_start,period_end,status,locked_at)
 VALUES(period,a,extract(year FROM pd),extract(month FROM pd),pd-1,pd+1,'locked',now());
 INSERT INTO public.dealer_payroll(dealer_id,club_id,period_id,employment_type,base_salary_vnd,total_shifts,total_hours,net_pay_vnd)
 VALUES(dealer,a,period,'full_time',180001,1,3,195001);
 IF has_table_privilege('authenticated','public.assistant_wage_reviews','INSERT,UPDATE,DELETE,SELECT')
 OR has_function_privilege('service_role','public.assistant_wage_review(uuid,date,integer,uuid,uuid,boolean,integer,text)','EXECUTE')
 OR has_function_privilege('anon','public.assistant_wage_review(uuid,date,integer,uuid,uuid,boolean,integer,text)','EXECUTE')
 THEN RAISE EXCEPTION 'review grants'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 PERFORM public.assistant_owner_support(a,d);
 IF (public.assistant_tour_base_days(a,d,1,tour) @> '{"assignments":1,"verified":0,"amount":null}') IS NOT TRUE
 THEN RAISE EXCEPTION 'missing preceding day counted'; END IF;
 PERFORM public.assistant_owner_support(a,d-1);
 BEGIN PERFORM public.assistant_tour_base_days(a,d,2,tour); RAISE EXCEPTION 'wrong revision';
 EXCEPTION WHEN no_data_found THEN NULL; END;
 BEGIN PERFORM public.assistant_tour_base_days(b,d,1,tour); RAISE EXCEPTION 'wrong club';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN PERFORM public.assistant_tour_base_days(a,d,1,tour); RAISE EXCEPTION 'not Owner';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
COMMIT;
