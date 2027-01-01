-- Only on the two-club archive after simulated Owner delivery.
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; b uuid:='92000000-0000-4000-8000-000000000002';
 d date; cutoff timestamptz; pd date; tour uuid; dealer uuid:=gen_random_uuid();
 att uuid:=gen_random_uuid(); sess uuid:=gen_random_uuid(); tbl uuid:=gen_random_uuid(); period uuid:=gen_random_uuid();
 r uuid; unpaid uuid; start_review jsonb; vote jsonb; previous_day jsonb; initial jsonb; changed jsonb;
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
 PERFORM public.assistant_owner_support(a,d-1);
 PERFORM public.assistant_owner_support(a,d);
 previous_day:=public.assistant_day_base_pay(a,d-1,1);
 r:=(public.record_club_expense(a,'salary_topup',60000,cutoff+interval '4 hours',
   p_payment_status=>'paid',p_payment_source=>'cash',p_tournament_id=>tour)->>'expense_id')::uuid;
 unpaid:=(public.record_club_expense(a,'salary_topup',60000,cutoff+interval '5 hours',
   p_payment_status=>'unpaid',p_tournament_id=>tour)->>'expense_id')::uuid;
 start_review:=public.assistant_wage_review(a,d,1,tour);
 initial:=start_review->'pay';
 IF (previous_day @> '{"pending":0,"rows":[{"dayAmount":60000,"unassigned":30000,"items":[{"amount":30000,"us":1800000000}]}]}') IS NOT TRUE
 OR (initial @> '{"pending":0,"rows":[{"dayAmount":120001,"unassigned":60001,"items":[{"amount":60000,"us":3600000000}]}]}') IS NOT TRUE
 OR initial#>>'{rows,0,items,0,assignment}' IS DISTINCT FROM previous_day#>>'{rows,0,items,0,assignment}'
 OR start_review->'decisions' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'cutoff or automatic classification'; END IF;
 BEGIN PERFORM public.assistant_wage_review(b,d,1,tour); RAISE EXCEPTION 'wrong club';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.assistant_wage_review(a,d,2,tour); RAISE EXCEPTION 'wrong revision';
 EXCEPTION WHEN no_data_found THEN NULL; END;
 BEGIN PERFORM public.assistant_wage_review(a,d,1,tour,unpaid,true,0,start_review->>'basis'); RAISE EXCEPTION 'unpaid';
 EXCEPTION WHEN no_data_found THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN PERFORM public.assistant_wage_review(a,d,1,tour,r,true,0,start_review->>'basis'); RAISE EXCEPTION 'not owner';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 vote:=public.assistant_wage_review(a,d,1,tour,r,true,0,start_review->>'basis');
 IF (vote->'decisions' @> '[{"version":1,"inSalary":true}]') IS NOT TRUE OR
   public.assistant_wage_review(a,d,1,tour,r,true,0,start_review->>'basis')->'decisions' IS DISTINCT FROM vote->'decisions'
 THEN RAISE EXCEPTION 'first decision or replay'; END IF;
 BEGIN PERFORM public.assistant_wage_review(a,d,1,tour,r,false,0,start_review->>'basis'); RAISE EXCEPTION 'stale choice';
 EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
 changed:=public.assistant_wage_review(a,d,1,tour,r,false,1,start_review->>'basis');
 IF (changed->'decisions' @> '[{"version":2,"inSalary":false}]') IS NOT TRUE OR
   (changed->'journal')-'asOf' IS DISTINCT FROM (start_review->'journal')-'asOf' OR
   (changed->'pay')-'asOf' IS DISTINCT FROM initial-'asOf' THEN RAISE EXCEPTION 'source mutation'; END IF;
 PERFORM public.record_club_expense(a,'salary_topup',-1000,cutoff+interval '6 hours',
   p_payment_status=>'paid',p_payment_source=>'cash',p_tournament_id=>tour,p_adjusts_id=>r);
 BEGIN PERFORM public.assistant_wage_review(a,d,1,tour,r,true,2,start_review->>'basis'); RAISE EXCEPTION 'stale source';
 EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
 IF (public.assistant_wage_review(a,d,1,tour)->'decisions' @> '[{"version":2,"inSalary":null}]') IS NOT TRUE
 THEN RAISE EXCEPTION 'decision reused after adjustment'; END IF;
END $$;
COMMIT;
SELECT 'PASS owner-only expense decisions, stale evidence, replay and adjustment, 180001 base across 06:00 with 90001 outside tables';
