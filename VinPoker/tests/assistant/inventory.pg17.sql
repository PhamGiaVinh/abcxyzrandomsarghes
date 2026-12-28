\i tests/assistant/identity.pg17.sql
RESET ROLE;
\i supabase/pending-migrations/20270129000025_assistant_journey.sql
\i supabase/pending-migrations/20270129000029_assistant_inventory_admin.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; b uuid:='92000000-0000-4000-8000-000000000002';
 u uuid:='91000000-0000-4000-8000-000000000001'; resource_id uuid:=gen_random_uuid();
 t timestamptz:=now()+interval '1 day'; row1 jsonb; row2 jsonb;
BEGIN
 IF has_function_privilege('service_role','public.assistant_inventory_save(uuid,uuid,text,text,timestamptz,integer,bigint,integer)','EXECUTE')
 THEN RAISE EXCEPTION 'bot grant'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN
 PERFORM public.assistant_inventory_save(a,resource_id,'ride','Airport',t,2,50,0);
 RAISE EXCEPTION 'wrong actor'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 row1:=public.assistant_inventory_save(a,resource_id,'ride','Airport',t,2,50,0);
 IF public.assistant_inventory_save(a,resource_id,'ride','Airport',t,2,50,0) IS DISTINCT FROM row1
 OR public.assistant_inventory_list(a,t,t+interval '1 hour') IS DISTINCT FROM jsonb_build_array(row1)
 OR public.assistant_inventory_list(b,t,t+interval '1 hour') IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'scope'; END IF;
 RESET ROLE;
 UPDATE public.assistant_inventory SET reserved=1 WHERE id=(row1->>'id')::uuid;
 SET LOCAL ROLE authenticated;
 BEGIN
 PERFORM public.assistant_inventory_save(a,resource_id,'ride','Airport',t,0,60,1);
 RAISE EXCEPTION 'lost reservation'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 row2:=public.assistant_inventory_save(a,resource_id,'ride','Airport',t,1,60,1);
 BEGIN
 PERFORM public.assistant_inventory_save(a,resource_id,'ride','Airport',t,3,55,1);
 RAISE EXCEPTION 'lost update'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 RESET ROLE;
 IF row2->>'reserved' IS DISTINCT FROM '1' OR (SELECT count(*) FROM public.assistant_inventory_history)<>2
 OR NOT EXISTS(SELECT FROM public.assistant_inventory_history WHERE actor=u AND revision=2 AND previous->>'price'='50' AND current_value=row2)
 THEN RAISE EXCEPTION 'audit'; END IF;
END $$;
SELECT 'PASS inventory grants, scoped listing, replay, reserved floor, stale revision and audit';
