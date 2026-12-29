\i supabase/pending-migrations/20270129000146_assistant_complaint_digest.sql
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; t uuid;
 d date:=current_date-100; hi timestamptz; r jsonb; q jsonb; revised jsonb;
BEGIN
 SELECT ((d+1)+time '06:00') AT TIME ZONE timezone INTO STRICT hi FROM public.club_settings WHERE club_id=a;
 SELECT id INTO STRICT t FROM public.assistant_support_cases WHERE decision_key='111:772' AND club_id=a;
 UPDATE public.assistant_support_cases SET opened_at=hi-interval '5 hours',closed_at=hi+interval '2 hours' WHERE id=t;
 UPDATE public.assistant_case_events SET happened_at=hi+CASE
   WHEN id IN (SELECT assignment FROM public.assistant_case_categories WHERE ticket=t AND category='complaint') THEN interval '-4 hours'
   WHEN action='return' THEN interval '-2 hours' WHEN action='take' THEN interval '0 seconds' ELSE interval '2 hours' END
 WHERE case_id=t;
 UPDATE public.assistant_case_categories SET recorded_at=CASE WHEN category='complaint' THEN hi-interval '3 hours' ELSE hi END WHERE ticket=t;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 r:=public.assistant_owner_support(a,d);
 RESET ROLE;
 q:=public.assistant_queue_counts(r);
 IF (q @> '{"complaints":1,"waitingComplaints":1,"unclassified":0}') IS NOT TRUE OR q::text LIKE '%'||t::text||'%'
 THEN RAISE EXCEPTION 'boundary %',q; END IF;
 IF public.assistant_queue_counts(r-'openCategories') ? 'complaints'
 OR public.assistant_queue_counts(jsonb_set(r,ARRAY['openCategories',t::text,'event'],'0')) ? 'complaints'
 OR public.assistant_queue_counts(jsonb_set(r,'{openCategories}','{}')) ? 'complaints'
 OR (public.assistant_queue_counts(jsonb_set(r,ARRAY['openCategories',t::text],'null')) @> '{"complaints":0,"unclassified":1}') IS NOT TRUE
 THEN RAISE EXCEPTION 'missing evidence'; END IF;
 UPDATE public.assistant_case_events SET happened_at=hi-interval '1 minute' WHERE case_id=t AND happened_at=hi;
 UPDATE public.assistant_case_categories SET recorded_at=hi-interval '1 second' WHERE ticket=t AND category='support';
 SET LOCAL ROLE authenticated;
 revised:=public.assistant_correct_support_day(a,d,1,gen_random_uuid(),'late_event');
 IF public.assistant_support_version(a,d,1) IS DISTINCT FROM r THEN RAISE EXCEPTION 'rewritten'; END IF;
 RESET ROLE;
 IF (public.assistant_queue_counts(revised) @> '{"complaints":0,"waitingComplaints":0,"unclassified":0,"backlog":1}') IS NOT TRUE
 THEN RAISE EXCEPTION 'revision'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS complaint cutoff, missing evidence, aggregate privacy and revision';
