\i tests/assistant/owner.pg17.sql
\i supabase/pending-migrations/20270129000071_assistant_cost_controls.sql
\i supabase/pending-migrations/20270129000072_assistant_cost_report.sql
-- Local PostgREST sets request.jwt.claims. Preserve the SQL-only fixture fallback.
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub',
 nullif(current_setting('request.jwt.claim.sub',true),''))::uuid
$$;
\i supabase/pending-migrations/20270130000008_assistant_metered_usage.sql
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002'; id1 uuid:=gen_random_uuid();
 id2 uuid:=gen_random_uuid(); actor uuid:='91000000-0000-4000-8000-000000000001';
BEGIN
 IF has_function_privilege('authenticated','public.assistant_settle_model(uuid,uuid,bigint,bigint,bigint)','EXECUTE')
 OR has_function_privilege('anon','public.assistant_reserve_model(uuid,text,text,uuid,bigint,bigint,bigint)','EXECUTE')
 OR has_function_privilege('authenticated','public.assistant_cost_report_before_usage(uuid,date)','EXECUTE')
 THEN RAISE EXCEPTION 'usage grants'; END IF;
 INSERT INTO public.assistant_caps(club_id,dept,revision,cap,actor)
 VALUES(a,'club',1,100,actor),(a,'concierge',1,100,actor);
 IF public.assistant_reserve_model(a,'concierge','test',id1,10,0,0)
 OR NOT public.assistant_reserve_model(a,'concierge','test',id1,10,101,500)
 OR public.assistant_reserve_model(a,'concierge','test',id1,10,1000,2000)
 OR public.assistant_settle_model(b,id1,2,5,1)
 OR public.assistant_settle_model(a,id1,1,5,1)
 OR public.assistant_settle_model(a,id1,2,NULL,1)
 OR public.assistant_settle_model(a,id1,2,-1,3)
 THEN RAISE EXCEPTION 'invalid metered input'; END IF;
 BEGIN
   PERFORM public.assistant_settle_model(a,id1,2);
   RAISE EXCEPTION 'legacy settlement accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 IF NOT EXISTS(SELECT FROM public.assistant_model_calls WHERE request_id=id1 AND actual IS NULL AND prompt_nano=101)
 THEN RAISE EXCEPTION 'hold changed'; END IF;
 IF NOT public.assistant_settle_model(a,id1,2,5,1) THEN RAISE EXCEPTION 'rounding'; END IF;
 IF NOT public.assistant_settle_model(a,id1,2,5,1) OR public.assistant_settle_model(a,id1,2,6,1)
 THEN RAISE EXCEPTION 'replay'; END IF;
 IF NOT public.assistant_reserve_model(a,'concierge','test',id2,10)
 THEN RAISE EXCEPTION 'legacy hold'; END IF;
 IF public.assistant_settle_model(a,id2,0,0,0) OR NOT public.assistant_settle_model(a,id2,0)
 THEN RAISE EXCEPTION 'legacy settlement'; END IF;
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 IF public.assistant_cost_report(a,(SELECT business_day FROM public.assistant_model_calls WHERE request_id=id1))
  #>ARRAY['monthToDate','0','usage',id2::text] IS NOT NULL THEN RAISE EXCEPTION 'invented tariff'; END IF;
 PERFORM set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
 BEGIN
   PERFORM public.assistant_cost_report(a,current_date);
   RAISE EXCEPTION 'foreign reader';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;
\echo PASS tariff rounding, actor, cross-club, altered usage replay, legacy isolation
