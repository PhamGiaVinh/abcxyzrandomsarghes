\i supabase/pending-migrations/20270129000096_assistant_effort_receipt.sql
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; d date; receipt jsonb; principal text;
BEGIN
 FOREACH principal IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_function_privilege(principal,'public.assistant_compute_work(uuid,date,integer,date,date)','EXECUTE')
   OR has_function_privilege(principal,'public.assistant_work_before_samples(uuid,date,integer,date,date)','EXECUTE')
   OR has_function_privilege(principal,'public.assistant_claim_before_effort(uuid,bigint)','EXECUTE')
   OR has_table_privilege(principal,'public.assistant_delivery_effort','SELECT,INSERT,UPDATE,DELETE')
   THEN RAISE EXCEPTION 'private effort grant %',principal; END IF;
 END LOOP;
 SELECT evidence INTO STRICT receipt FROM public.assistant_delivery_effort e
 JOIN public.assistant_owner_deliveries d USING(attempt)
 WHERE d.club_id='92000000-0000-4000-8000-000000000001' AND d.revision=4 AND d.state='accepted'
 AND d.business_day=(e.evidence->>'day')::date AND d.club_id=(e.evidence->>'club')::uuid;
 IF (receipt->>'savedSeconds')::numeric IS DISTINCT FROM -24.5
 OR (receipt->>'revision')::int IS DISTINCT FROM 4
 OR jsonb_array_length(receipt#>'{cases,0,samples}') IS DISTINCT FROM 2
 OR (receipt#>>'{cases,0,rework}')::int IS DISTINCT FROM 40
 OR (SELECT count(*) FROM jsonb_object_keys(receipt->'sampleEvidence'))<>2
 OR (SELECT array_agg((v->>'seconds')::int ORDER BY (v->>'seconds')::int)
     FROM jsonb_array_elements_text(receipt#>'{cases,0,samples}') ref(id)
     JOIN jsonb_each(receipt->'sampleEvidence') s(k,v) ON k=id
     WHERE v @> '{"locale":"vi","kind":"faq","complexity":2}'
     AND (v->>'day')::date BETWEEN (receipt->>'from')::date AND (receipt->>'until')::date)
    IS DISTINCT FROM ARRAY[60,91]
 THEN RAISE EXCEPTION 'missing measurement evidence'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN
   PERFORM public.assistant_work_report((receipt->>'club')::uuid,(receipt->>'day')::date,4,
    (receipt->>'from')::date,(receipt->>'until')::date);
   RAISE EXCEPTION 'non-owner read';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   PERFORM public.assistant_effort_receipt(a,(receipt->>'day')::date,4);
   RAISE EXCEPTION 'non-owner read delivery';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 d:=(receipt->>'day')::date;
 PERFORM public.assistant_record_work(a,gen_random_uuid(),'faq',2,120,NULL,d-1,'vi');
 IF (public.assistant_work_report(a,d,4,d-30,d-1)->>'savedSeconds')::numeric IS DISTINCT FROM -9
 OR (SELECT count(*) FROM jsonb_object_keys(public.assistant_work_report(a,d,4,d-30,d-1)->'sampleEvidence'))<>3
 OR public.assistant_effort_receipt(a,d,4) IS DISTINCT FROM receipt
 OR public.assistant_effort_receipt(a,d,3) IS NOT NULL
 OR public.assistant_effort_receipt(a,d-1,4) IS NOT NULL
 THEN RAISE EXCEPTION 'frozen evidence mismatch'; END IF;
 RESET ROLE;
 UPDATE public.assistant_owner_deliveries SET state='unknown',message_id=NULL WHERE club_id=a AND business_day=d AND revision=4;
 SET LOCAL ROLE authenticated;
 IF public.assistant_effort_receipt(a,d,4) IS NOT NULL THEN RAISE EXCEPTION 'unknown exposed as accepted'; END IF;
END $$;
ROLLBACK;
\i supabase/pending-migrations/ROLLBACK_20270130000011_assistant_effort_samples.sql
DO $$
DECLARE old_report jsonb;
BEGIN
 SELECT evidence INTO STRICT old_report FROM public.assistant_delivery_effort e
 JOIN public.assistant_owner_deliveries d USING(attempt)
 WHERE d.club_id='92000000-0000-4000-8000-000000000001' AND d.revision=4 AND d.state='accepted';
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 IF public.assistant_work_report((old_report->>'club')::uuid,(old_report->>'day')::date,4,
    (old_report->>'from')::date,(old_report->>'until')::date) IS DISTINCT FROM (old_report-'sampleEvidence')
 OR public.assistant_effort_receipt((old_report->>'club')::uuid,(old_report->>'day')::date,4) IS DISTINCT FROM old_report
 THEN RAISE EXCEPTION 'sample rollback drift'; END IF;
END $$;
SELECT 'PASS frozen sample days and durations, role grants, non-owner denial and rollback';
