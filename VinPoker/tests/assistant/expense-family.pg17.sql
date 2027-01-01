-- Isolated Owner archive after wage-race. Roll back all synthetic receipts.
BEGIN;
DO $$
DECLARE v public.assistant_wage_reviews; a uuid; d date; t uuid; lo timestamptz; hi timestamptz;
 root uuid; sibling uuid; child uuid; pending uuid; change_id uuid; summary jsonb; ledger jsonb;
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
 THEN RAISE EXCEPTION 'isolated archive required'; END IF;
 SELECT * INTO STRICT v FROM public.assistant_wage_reviews WHERE version=3;
 a:=v.club_id; d:=v.business_day; t:=v.tournament_id;
 SELECT (report->>'start')::timestamptz,(report->>'endExclusive')::timestamptz INTO STRICT lo,hi
 FROM public.assistant_owner_support_days WHERE club_id=a AND business_day=d AND revision=1;
 IF EXISTS(SELECT FROM unnest(ARRAY['anon','service_role']) r WHERE
   has_function_privilege(r,'public.assistant_tour_expense_family(uuid,date,integer,uuid,uuid)','EXECUTE'))
 THEN RAISE EXCEPTION 'unexpected expense family grant'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',v.actor::text,true);
 root:=(public.record_club_expense(a,'supplies',85000,lo-interval '48 hours',
   p_payment_status=>'paid',p_payment_source=>'cash',p_tournament_id=>t)->>'expense_id')::uuid;
 sibling:=(public.record_club_expense(a,'supplies',-7000,lo-interval '25 hours',
   p_payment_status=>'paid',p_payment_source=>'cash',p_tournament_id=>t,p_adjusts_id=>root)->>'expense_id')::uuid;
 child:=(public.record_club_expense(a,'supplies',2000,lo-interval '1 microsecond',
   p_payment_status=>'paid',p_payment_source=>'cash',p_tournament_id=>t,p_adjusts_id=>sibling)->>'expense_id')::uuid;
 pending:=(public.record_club_expense(a,'supplies',1500,lo-interval '3 hours',
   p_payment_status=>'unpaid',p_tournament_id=>t,p_adjusts_id=>root)->>'expense_id')::uuid;
 change_id:=(public.record_club_expense(a,'supplies',-3000,lo,
   p_payment_status=>'paid',p_payment_source=>'cash',p_tournament_id=>t,p_adjusts_id=>root)->>'expense_id')::uuid;
 PERFORM public.record_club_expense(a,'supplies',9000,hi,
   p_payment_status=>'paid',p_payment_source=>'cash',p_tournament_id=>t,p_adjusts_id=>root);
 ledger:=public.assistant_tour_expenses(a,d,1,t);
 summary:=public.assistant_tour_expense_family(a,d,1,t,change_id);
 IF (summary @> jsonb_build_object('root',root,'correction',change_id,'paid','77000','unpaid','1500',
   'rows',jsonb_build_array(jsonb_build_object('id',root),jsonb_build_object('id',sibling,'adjusts',root),
    jsonb_build_object('id',child,'adjusts',sibling),jsonb_build_object('id',pending,'paid',false),
    jsonb_build_object('id',change_id,'amount',-3000)))) IS NOT TRUE
 OR jsonb_array_length(summary->'rows')<>5 OR summary#>>'{rows,0,id}'<>root::text
 OR ledger-'asOf' IS DISTINCT FROM public.assistant_tour_expenses(a,d,1,t)-'asOf'
 OR summary-'asOf' IS DISTINCT FROM public.assistant_tour_expense_family(a,d,1,t,change_id)-'asOf'
 THEN RAISE EXCEPTION 'family total, ancestry, cutoff, replay or day drift'; END IF;
 BEGIN PERFORM public.assistant_tour_expense_family(a,d,2,t,change_id); RAISE EXCEPTION 'wrong revision';
 EXCEPTION WHEN no_data_found THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN PERFORM public.assistant_tour_expense_family(a,d,1,t,change_id); RAISE EXCEPTION 'not Owner';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',v.actor::text,true);
 PERFORM public.record_club_expense(a,'marketing',1000,lo+interval '1 hour',
   p_payment_status=>'paid',p_payment_source=>'cash',p_tournament_id=>t,p_adjusts_id=>root);
 BEGIN PERFORM public.assistant_tour_expense_family(a,d,1,t,change_id); RAISE EXCEPTION 'mixed categories';
 EXCEPTION WHEN no_data_found THEN NULL; END;
END $$;
ROLLBACK;
SELECT 'PASS expense family 77000 paid, 1500 unpaid, 5 receipts, nested adjustment, cutoff, Owner, revision and daily ledger';
