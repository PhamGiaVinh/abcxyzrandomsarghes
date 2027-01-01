-- The prior two-session fixture committed a decision on the 60,000 root.
-- Roll back this day's additional choices so rollback 099 must still expose version 3.
BEGIN;
DO $$
DECLARE v public.assistant_wage_reviews; delta uuid; ad uuid; basis text; first_read jsonb; current_read jsonb; a uuid; d date; t uuid;
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 THEN RAISE EXCEPTION 'isolated archive required'; END IF;
 IF EXISTS(SELECT FROM unnest(ARRAY['authenticated','anon','service_role']) r WHERE
   has_function_privilege(r,'public.assistant_wage_before_groups(uuid,date,integer,uuid,uuid,boolean,integer,text)','EXECUTE'))
 THEN RAISE EXCEPTION 'unexpected group grant'; END IF;
 IF has_function_privilege('authenticated','public.assistant_wage_before_costs(uuid,date,integer,uuid,uuid,boolean,integer,text)','EXECUTE')
 THEN RAISE EXCEPTION 'unexpected inner grant'; END IF;
 SELECT * INTO STRICT v FROM public.assistant_wage_reviews WHERE version=3;
 a:=v.club_id; d:=v.business_day; t:=v.tournament_id;
 SELECT id INTO STRICT delta FROM public.club_expenses WHERE club_id=a AND tournament_id=t AND adjusts_id=v.expense_id;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',v.actor::text,true);
 first_read:=public.assistant_wage_review(a,d,1,t);
 IF first_read ? 'outsideGroups' OR first_read->'costs' IS DISTINCT FROM
   '{"base":"60000","partTime":null,"inside":"60000","outside":null,"pending":1,"unpaid":1,"holds":["decisions"],"subtotal":null}'::jsonb
 THEN RAISE EXCEPTION 'missing decision or idle cost %',first_read->'costs'; END IF;
 current_read:=public.assistant_wage_review(a,d,1,t,delta,true,0,v.basis);
 IF current_read->'outsideGroups' IS DISTINCT FROM '[]'::jsonb OR current_read->'costs' IS DISTINCT FROM
   '{"base":"60000","partTime":null,"inside":"59000","outside":null,"pending":0,"unpaid":1,"holds":[],"subtotal":"60000"}'::jsonb
 THEN RAISE EXCEPTION 'included salary counted twice %',current_read->'costs'; END IF;
 current_read:=public.assistant_wage_review(a,d,1,t,v.expense_id,false,3,v.basis);
 IF current_read#>'{costs,holds}' IS DISTINCT FROM '["amounts"]'::jsonb
 OR current_read#>'{costs,subtotal}' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'negative wage classification'; END IF;
 current_read:=public.assistant_wage_review(a,d,1,t,delta,false,1,v.basis);
 IF current_read->'costs' IS DISTINCT FROM
   '{"base":"60000","partTime":null,"inside":null,"outside":"59000","pending":0,"unpaid":1,"holds":[],"subtotal":"119000"}'::jsonb
 OR current_read->'costs' IS DISTINCT FROM public.assistant_wage_review(a,d,1,t,delta,false,1,v.basis)->'costs'
 OR (current_read->'journal')-'asOf' IS DISTINCT FROM (first_read->'journal')-'asOf'
 OR (current_read->'pay')-'asOf' IS DISTINCT FROM (first_read->'pay')-'asOf'
 THEN RAISE EXCEPTION 'signed expense, replay or wage drift'; END IF;
 IF current_read->'outsideGroups' IS DISTINCT FROM jsonb_build_array(jsonb_build_object(
   'category','salary_topup','amount','59000','receipts',jsonb_build_array(least(delta,v.expense_id),greatest(delta,v.expense_id))))
 THEN RAISE EXCEPTION 'signed category receipts'; END IF;
 ad:=(public.record_club_expense(a,'marketing',12000,(first_read#>>'{journal,rows,0,at}')::timestamptz,
   p_payment_status=>'paid',p_payment_source=>'cash',p_tournament_id=>t)->>'expense_id')::uuid;
 current_read:=public.assistant_wage_review(a,d,1,t);
 IF current_read ? 'outsideGroups' THEN RAISE EXCEPTION 'stale grouping'; END IF;
 basis:=current_read->>'basis';
 PERFORM public.assistant_wage_review(a,d,1,t,v.expense_id,false,4,basis);
 PERFORM public.assistant_wage_review(a,d,1,t,delta,false,2,basis);
 current_read:=public.assistant_wage_review(a,d,1,t,ad,false,0,basis);
 IF current_read#>>'{costs,subtotal}' IS DISTINCT FROM '131000'
 OR jsonb_array_length(current_read->'outsideGroups') IS DISTINCT FROM 2
 OR current_read#>'{outsideGroups,0}' IS DISTINCT FROM jsonb_build_object(
   'category','marketing','amount','12000','receipts',jsonb_build_array(ad))
 OR current_read#>>'{outsideGroups,1,amount}' IS DISTINCT FROM '59000'
 OR current_read->'outsideGroups' IS DISTINCT FROM public.assistant_wage_review(a,d,1,t,ad,false,0,basis)->'outsideGroups'
 THEN RAISE EXCEPTION 'category split or repeated decision'; END IF;
 PERFORM public.record_club_expense(a,'rent',10000,(first_read#>>'{journal,rows,0,at}')::timestamptz,
   p_payment_status=>'paid',p_payment_source=>'cash',p_tournament_id=>t);
 current_read:=public.assistant_wage_review(a,d,1,t);
 IF current_read#>'{costs,holds}' IS DISTINCT FROM '["decisions","overhead"]'::jsonb
 OR current_read ? 'outsideGroups' OR current_read#>'{costs,pending}' IS DISTINCT FROM '4'::jsonb
 OR current_read#>'{costs,subtotal}' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'shared or stale source'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS outside salary groups 59000 plus marketing 12000, subtotal 131000, included, stale, unpaid and overhead excluded';
SELECT 'PASS signed 60000 - 1000 inside salary stays 60000, outside becomes 119000, idle and unpaid excluded, stale and overhead held';
