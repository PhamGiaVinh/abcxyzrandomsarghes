\i tests/assistant/owner.pg17.sql
\i supabase/migrations/20270129000073_assistant_work_measurement.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; d date:=current_date-4;
 ticket uuid; sample uuid:=gen_random_uuid(); r jsonb;
BEGIN
 SELECT id INTO STRICT ticket FROM public.assistant_support_cases WHERE decision_key='411:2';
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN PERFORM public.assistant_record_work(a,ticket,'faq',2,60,40,NULL,NULL);
 RAISE EXCEPTION 'unauthorized'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 IF NOT public.assistant_record_work(a,ticket,'faq',2,60,40,NULL,NULL) THEN RAISE EXCEPTION 'record'; END IF;
 IF public.assistant_record_work(a,ticket,'faq',2,60,0,NULL,NULL) THEN RAISE EXCEPTION 'overwrite'; END IF;
 PERFORM public.assistant_record_work(a,gen_random_uuid(),'faq',2,1000,NULL,d-2,'en');
 PERFORM public.assistant_record_work(a,gen_random_uuid(),'room',2,1000,NULL,d-2,'vi');
 PERFORM public.assistant_record_work(a,gen_random_uuid(),'faq',1,1000,NULL,d-2,'vi');
 PERFORM public.assistant_record_work(a,gen_random_uuid(),'faq',2,1000,NULL,d-8,'vi');
 r:=public.assistant_work_report(a,d,1,d-7,d-1);
 IF r->'savedSeconds' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'missing reference'; END IF;
 PERFORM public.assistant_record_work(a,sample,'faq',2,60,NULL,d-7,'vi');
 PERFORM public.assistant_record_work(a,sample,'faq',2,60,NULL,d-7,'vi');
 PERFORM public.assistant_record_work(a,gen_random_uuid(),'faq',2,91,NULL,d-1,'vi');
 r:=public.assistant_work_report(a,d,1,d-7,d-1);
 IF (r->>'savedSeconds')::numeric IS DISTINCT FROM -24.5 OR r#>>'{cases,0,n}' IS DISTINCT FROM '2'
 OR NOT (r#>'{cases,0,samples}' ? sample::text) THEN RAISE EXCEPTION 'median mismatch %',r; END IF;
 BEGIN PERFORM public.assistant_work_report(a,d,1,d-7,d);
 RAISE EXCEPTION 'period overlap'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;
SELECT 'PASS scoped median, missing evidence, negative savings, rework, sample replay and period';
