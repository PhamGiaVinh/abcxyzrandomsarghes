-- Only on the two-club archive after simulated Owner delivery.
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; b uuid:='92000000-0000-4000-8000-000000000002';
 d date; cutoff timestamptz; tour uuid;
 r uuid; unpaid uuid; start_review jsonb; vote jsonb; previous_day jsonb; initial jsonb; changed jsonb;
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
   OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
   OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
   OR (SELECT count(*) FROM public.clubs)<>2 THEN RAISE EXCEPTION 'isolated archive required'; END IF;
 SELECT business_day,(report->>'start')::timestamptz
 INTO STRICT d,cutoff FROM public.assistant_owner_support_days WHERE club_id=a AND revision=1
   AND report#>'{registrations,botTours}' ? (SELECT id::text FROM public.tournament_registrations WHERE club_id=a AND reference_code='TESTMARGIN');
 SELECT tournament_id INTO STRICT tour FROM public.tournament_registrations WHERE club_id=a AND reference_code='TESTMARGIN';
 SELECT id INTO STRICT unpaid FROM public.club_expenses WHERE club_id=a AND tournament_id=tour AND payment_status='unpaid';
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 previous_day:=public.assistant_day_base_pay(a,d-1,1);
 r:=(public.record_club_expense(a,'salary_topup',60000,cutoff+interval '4 hours',
   p_payment_status=>'paid',p_payment_source=>'cash',p_tournament_id=>tour)->>'expense_id')::uuid;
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
