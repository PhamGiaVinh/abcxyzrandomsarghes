-- Only the disposable customer events move to the preceding business day.
DO $$
DECLARE b uuid:='92000000-0000-4000-8000-000000000002'; n int; due date; snap jsonb; q jsonb;
BEGIN
 IF current_database()<>'vp_ai_00' OR current_user<>'vp_fixture' OR inet_server_port()<>56483
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR EXISTS(SELECT FROM pg_extension WHERE extname='pg_net')
 THEN RAISE EXCEPTION 'isolated cluster required'; END IF;
 FOR n IN 1..2 LOOP
   IF (SELECT count(*) FROM public.assistant_replies WHERE split_part(event_key,':',1)=(710+n)::text
     AND club_id=('92000000-0000-4000-8000-00000000000'||n)::uuid AND state='accepted')<>24
   OR (SELECT count(*) FROM public.assistant_request_intake WHERE split_part(event_key,':',1)=(710+n)::text)<>6
   OR (SELECT count(DISTINCT r.locale) FROM public.assistant_request_intake i JOIN public.assistant_replies r USING(event_key)
     WHERE split_part(event_key,':',1)=(710+n)::text AND r.sources='[{"id":"switch-air","version":1}]'
     AND r.feedback_invited AND r.chat_id%2=0)<>6
   OR (SELECT count(*) FROM public.assistant_feedback_events WHERE split_part(event_key,':',1)=(710+n)::text
     AND kind='resolution' AND value=1)<>3 THEN RAISE EXCEPTION 'receipt mismatch for %',n; END IF;
 END LOOP;
 SELECT (statement_timestamp() AT TIME ZONE timezone)::date-1 INTO STRICT due FROM public.club_settings WHERE club_id=b;
 UPDATE public.assistant_replies SET queued_at=queued_at-interval '24 hours', claimed_at=claimed_at-interval '24 hours',
   finished_at=finished_at-interval '24 hours' WHERE split_part(event_key,':',1) IN ('711','712');
 UPDATE public.assistant_feedback_events SET received_at=received_at-interval '24 hours'
   WHERE split_part(event_key,':',1) IN ('711','712');
 IF public.assistant_run_daily()<>1 THEN RAISE EXCEPTION 'missing daily job'; END IF;
 IF public.assistant_run_daily()<>0 THEN RAISE EXCEPTION 'duplicate daily job'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 snap:=public.assistant_owner_support(b,due);
 RESET ROLE;
 q:=public.assistant_queue_counts(snap);
 IF (q @> '{"intakeTotal":6,"intakeVerified":3,"intakeStaff":0,"intakeOpen":3,"intakeUnknown":0}') IS NOT TRUE
 OR jsonb_array_length(snap#>'{activity,contacts}') IS DISTINCT FROM 12
 OR jsonb_array_length(snap#>'{activity,clarifications}') IS DISTINCT FROM 12
 OR jsonb_array_length(snap#>'{activity,answers}') IS DISTINCT FROM 12
 OR (SELECT count(*) FROM jsonb_each(snap->'standaloneCases') c
   JOIN public.assistant_request_intake i ON i.case_id::text=c.key AND i.event_key=c.value->>'source'
   JOIN public.assistant_replies r ON r.event_key=i.event_key AND r.club_id=b AND r.event_key LIKE '712:%'
   WHERE c.value->>'outcome'=CASE WHEN r.chat_id%4=0 THEN 'verified' ELSE 'open' END)<>6
 THEN RAISE EXCEPTION 'daily source or count mismatch %',q; END IF;
END $$;
SELECT 'PASS 48 accepted events, 12 intake IDs across two clubs and exact six-source digest, daily replay';
