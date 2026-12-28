\i tests/assistant/owner.pg17.sql
\i supabase/pending-migrations/20270129000071_assistant_cost_controls.sql
\i supabase/pending-migrations/20270129000072_assistant_cost_report.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; b uuid:=gen_random_uuid();
 x uuid:=gen_random_uuid(); y uuid:=gen_random_uuid(); d date; v jsonb;
BEGIN
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 BEGIN PERFORM public.assistant_budget(b,'club',0,100); RAISE EXCEPTION 'foreign cap';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF has_function_privilege('authenticated','public.assistant_settle_model(uuid,uuid,bigint)','EXECUTE') THEN RAISE EXCEPTION 'client settlement'; END IF;
 PERFORM public.assistant_budget(a,'club',0,100);
 BEGIN PERFORM public.assistant_budget(a,'club',0,200); RAISE EXCEPTION 'stale';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
 SET LOCAL ROLE service_role;
 IF public.assistant_reserve_model(a,'staff','test',x,1) THEN RAISE EXCEPTION 'missing cap'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM public.assistant_budget(a,'staff',0,80);
 PERFORM public.assistant_budget(a,'owner',0,100);
 SET LOCAL ROLE service_role;
 IF public.assistant_reserve_model(a,'staff','test',x,81) THEN RAISE EXCEPTION 'department'; END IF;
 IF NOT public.assistant_reserve_model(a,'staff','test',x,80) THEN RAISE EXCEPTION 'reserve'; END IF;
 IF public.assistant_reserve_model(a,'staff','test',x,80) OR public.assistant_reserve_model(a,'owner','test',y,21)
 THEN RAISE EXCEPTION 'replay or club cap'; END IF;
 RESET ROLE;
 SELECT business_day INTO STRICT d FROM public.assistant_model_calls WHERE request_id=x;
 SET LOCAL ROLE authenticated;
 v:=public.assistant_cost_report(a,d);
 IF v#>'{monthToDate,0,actual_micros}' IS DISTINCT FROM 'null'::jsonb OR v#>>'{monthToDate,0,held_micros}' IS DISTINCT FROM '80'
 THEN RAISE EXCEPTION 'unknown spend'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_settle_model(b,x,10) THEN RAISE EXCEPTION 'foreign settlement'; END IF;
 IF NOT public.assistant_settle_model(a,x,10) THEN RAISE EXCEPTION 'settle'; END IF;
 IF NOT public.assistant_settle_model(a,x,10) OR public.assistant_settle_model(a,x,9) OR public.assistant_reserve_model(a,'staff','test',x,1)
 THEN RAISE EXCEPTION 'settlement replay'; END IF;
 IF NOT public.assistant_reserve_model(a,'owner','test',y,90) THEN RAISE EXCEPTION 'released balance'; END IF;
 PERFORM public.assistant_settle_model(a,y,95);
 IF public.assistant_reserve_model(a,'staff','test',gen_random_uuid(),1) THEN RAISE EXCEPTION 'overrun'; END IF;
 SET LOCAL ROLE authenticated;
 v:=public.assistant_cost_report(a,d);
 IF v#>>'{monthToDate,0,overruns}' IS DISTINCT FROM '1' OR v#>>'{monthToDate,0,actual_micros}' IS DISTINCT FROM '95'
 OR v#>>'{monthToDate,1,requests,0}' IS DISTINCT FROM x::text THEN RAISE EXCEPTION 'report'; END IF;
 IF jsonb_array_length(v->'monthToDate') IS DISTINCT FROM 2
 OR v#>'{monthToDate,0,requests}' IS DISTINCT FROM jsonb_build_array(y)
 OR v#>'{monthToDate,1,requests}' IS DISTINCT FROM jsonb_build_array(x)
 OR (SELECT sum((row->>'actual_micros')::numeric) FROM jsonb_array_elements(v->'monthToDate') row) IS DISTINCT FROM 105
 OR EXISTS(SELECT FROM jsonb_array_elements(v->'monthToDate') row
 WHERE (row @> '{"calls":1,"settled":1,"held_micros":"0"}') IS NOT TRUE)
 THEN RAISE EXCEPTION 'cost evidence reconciliation'; END IF;
 IF public.assistant_cost_report(a,d-1)->'monthToDate' IS DISTINCT FROM '[]'::jsonb
 OR public.assistant_cost_report(a,(date_trunc('month',d)+interval '1 month')::date)->'monthToDate' IS DISTINCT FROM '[]'::jsonb
 THEN RAISE EXCEPTION 'cost outside month or day'; END IF;
END $$;
SELECT 'PASS caps, reservation, unknown cost, settlement, overrun and scoped evidence';
