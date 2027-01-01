-- Only shift timestamps of the synthetic events to simulate the next business morning.
DO $$
DECLARE a uuid; k text; b int; d date; snap jsonb; q jsonb; case_key text; u jsonb;
BEGIN
 IF current_database()<>'vp_ai_00' OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
 THEN RAISE EXCEPTION 'isolated TEST only'; END IF;
 IF EXISTS((TABLE public.test_selector_before EXCEPT ALL TABLE public.assistant_faq_versions)
   UNION ALL (TABLE public.assistant_faq_versions EXCEPT ALL TABLE public.test_selector_before))
 THEN RAISE EXCEPTION 'approved FAQ changed'; END IF;
 UPDATE public.assistant_replies SET queued_at=queued_at-interval '24 hours',
   claimed_at=claimed_at-interval '24 hours',finished_at=finished_at-interval '24 hours'
 WHERE split_part(event_key,':',1) IN ('731','732');
 UPDATE public.assistant_support_cases SET opened_at=opened_at-interval '24 hours' WHERE bot_id=731;
 UPDATE public.assistant_case_events SET happened_at=happened_at-interval '24 hours'
 WHERE case_id IN (SELECT id FROM public.assistant_support_cases WHERE bot_id=731);
 FOR n IN 1..2 LOOP
   b:=730+n;
   a:=('92000000-0000-4000-8000-00000000000'||n)::uuid;
   SELECT (statement_timestamp() AT TIME ZONE timezone)::date-1 INTO STRICT d FROM public.club_settings WHERE club_id=a;
   IF (SELECT count(*) FROM public.assistant_replies WHERE event_key LIKE b||':%')<>56
     OR (SELECT count(*) FROM public.assistant_model_calls WHERE club_id=a AND model='TEST-selector')<>14
     OR (SELECT count(*) FROM public.assistant_support_cases WHERE bot_id=b)<>(CASE WHEN n=1 THEN 28 ELSE 0 END)
   THEN RAISE EXCEPTION 'selector count mismatch club %',n; END IF;
   SET LOCAL ROLE authenticated;
   PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
   snap:=public.assistant_owner_support(a,d);
   IF snap IS DISTINCT FROM public.assistant_owner_support(a,d) THEN RAISE EXCEPTION 'revision drift'; END IF;
   RESET ROLE;
   q:=public.assistant_queue_counts(snap);
   IF q->>'intakeTotal' IS DISTINCT FROM '28' OR q->>'intakeVerified' IS DISTINCT FROM '0'
     OR q#>>'{intakeUsage,without}' IS DISTINCT FROM '14'
     OR q#>>'{intakeUsage,pending}' IS DISTINCT FROM '1' OR q#>'{intakeUsage,micros}' IS DISTINCT FROM 'null'::jsonb
   THEN RAISE EXCEPTION 'selector digest club %, intake %, verified %, usage %',n,q->>'intakeTotal',q->>'intakeVerified',q->'intakeUsage'; END IF;
   FOR i IN 461..488 LOOP
     k:=b||':'||i;
     SELECT t.case_id::text INTO STRICT case_key FROM public.assistant_request_intake t
       JOIN public.assistant_replies r USING(event_key)
       JOIN public.assistant_replies s ON s.offer_key=r.event_key AND s.club_id=r.club_id AND s.chat_id=r.chat_id
       WHERE r.event_key=k AND r.club_id=a AND r.chat_id=9000+i AND r.locale='vi' AND r.state='accepted'
         AND r.needs_staff AND r.sources='[]' AND s.event_key=b||':'||(i+1000) AND s.state='accepted'
         AND s.support_outcome=CASE WHEN n=1 THEN 'waiting' ELSE 'declined' END;
     u:=snap->'intakeUsage'->case_key;
     IF snap->'standaloneCases'->case_key IS DISTINCT FROM jsonb_build_object('source',k,'outcome',
       CASE WHEN n=1 THEN 'staff' ELSE 'open' END)
       OR u->>'source' IS DISTINCT FROM k
       OR (CASE WHEN i<475 THEN u->>'state' IS DISTINCT FROM 'no_hold' OR u->>'micros' IS DISTINCT FROM '0'
         ELSE NOT EXISTS(SELECT FROM public.assistant_model_calls m WHERE m.club_id=a AND m.request_id=(u->>'request')::uuid
         AND m.model='TEST-selector' AND m.dept='concierge' AND m.reserved=70
         AND CASE WHEN i=488 THEN m.actual IS NULL AND u->>'state'='pending' AND u->'micros'='null'::jsonb
           ELSE m.actual=2 AND m.prompt_tokens=5 AND m.completion_tokens=3 AND u->>'state'='used' AND u->>'micros'='2' END) END)
       OR (n=1 AND NOT EXISTS(SELECT FROM public.assistant_support_cases WHERE club_id=a AND bot_id=b AND chat_id=9000+i
         AND offer_key=k AND decision_key=b||':'||(i+1000) AND state='waiting'))
     THEN RAISE EXCEPTION 'T% selector attribution club %',i,n; END IF;
   END LOOP;
 END LOOP;
END $$;
SELECT 'PASS T'||i||' both clubs, FAQ unchanged, consent and Owner cost source verified' FROM generate_series(461,488) i;
