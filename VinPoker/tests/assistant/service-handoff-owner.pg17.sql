-- Disposable service matrix only. Keep the receipt chain intact while simulating the next morning.
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 owner_id uuid:='91000000-0000-4000-8000-000000000001';
 inbox jsonb; other_inbox jsonb; ticket record; item jsonb; pos int; msg bigint;
BEGIN
 IF current_database()<>'vp_ai_00' OR current_user<>'vp_fixture' OR inet_server_port()<>56483
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR EXISTS(SELECT FROM pg_extension WHERE extname='pg_net')
 THEN RAISE EXCEPTION 'isolated PG17 fixture required'; END IF;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES(a,owner_id,716,87,clock_timestamp());
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
 other_inbox:=public.assistant_inbox(b);
 IF NOT public.assistant_daily_schedule(a,true) THEN RAISE EXCEPTION 'owner schedule'; END IF;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 inbox:=public.assistant_inbox(a);
 RESET ROLE;
 FOR ticket IN SELECT c.*,r.locale,r.sources FROM public.assistant_support_cases c
   JOIN public.assistant_replies r ON r.event_key=c.offer_key WHERE c.bot_id=716 LOOP
   SELECT x INTO STRICT item FROM jsonb_array_elements(inbox) x WHERE x->>'id'=ticket.id::text;
   IF item->>'locale' IS DISTINCT FROM ticket.locale OR item->'sources' IS DISTINCT FROM ticket.sources
     OR item->>'state' IS DISTINCT FROM 'waiting' OR ticket.club_id<>a
     OR EXISTS(SELECT FROM jsonb_array_elements(other_inbox) x WHERE x->>'id'=ticket.id::text)
     OR EXISTS(SELECT FROM public.assistant_case_inbound WHERE case_id=ticket.id)
   THEN RAISE EXCEPTION 'inbox receipt mismatch %',ticket.offer_key; END IF;
   IF (ticket.chat_id-30000)%30=0 THEN
     SET LOCAL ROLE authenticated;
     PERFORM public.assistant_case_action(a,ticket.id,'take',item->>'actionRevision');
     SELECT x INTO STRICT item FROM jsonb_array_elements(public.assistant_inbox(a)) x
       WHERE x->>'id'=ticket.id::text AND x->>'mine'='true' AND x->>'state'='assigned';
     IF ticket.chat_id<=30090 THEN
       PERFORM public.assistant_case_action(a,ticket.id,'close',item->>'actionRevision');
     END IF;
     RESET ROLE;
   END IF;
 END LOOP;
 SET LOCAL ROLE service_role;
 IF NOT public.assistant_owner_subscribe(a,717,87,true,101,716,ceil(extract(epoch FROM clock_timestamp()))::bigint)
 THEN RAISE EXCEPTION 'owner subscription'; END IF;
 FOR i IN 0..5 LOOP
   FOREACH pos IN ARRAY ARRAY[25,26,30] LOOP
     msg:=30000+(30*i+pos)*10+CASE WHEN pos=25 THEN 1 ELSE 5 END;
     IF public.assistant_feedback(a,716,30000+30*i+pos,msg,'yes') IS DISTINCT FROM (pos<>30)
       OR public.assistant_feedback(a,716,30000+30*i+pos,msg,'yes')
     THEN RAISE EXCEPTION 'feedback T%',30*i+pos; END IF;
   END LOOP;
 END LOOP;
 RESET ROLE;
 UPDATE public.assistant_support_cases SET opened_at=opened_at-interval '24 hours',closed_at=closed_at-interval '24 hours' WHERE bot_id=716;
 UPDATE public.assistant_case_events SET happened_at=happened_at-interval '24 hours'
 WHERE case_id IN (SELECT id FROM public.assistant_support_cases WHERE bot_id=716);
 UPDATE public.assistant_replies SET queued_at=queued_at-interval '24 hours',claimed_at=claimed_at-interval '24 hours',
   finished_at=finished_at-interval '24 hours' WHERE event_key LIKE '716:%';
 UPDATE public.assistant_feedback_events SET received_at=received_at-interval '24 hours' WHERE event_key LIKE '716:%';
END $$;

DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; d date; snap jsonb; q jsonb; x record; bucket text; expected text;
BEGIN
 SELECT (statement_timestamp() AT TIME ZONE timezone)::date-1 INTO STRICT d FROM public.club_settings WHERE club_id=a;
 PERFORM public.assistant_run_daily();
 IF public.assistant_run_daily()<>0 THEN RAISE EXCEPTION 'daily replay'; END IF;
 SELECT report INTO STRICT snap FROM public.assistant_owner_support_days WHERE club_id=a AND business_day=d AND revision=1;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 IF snap IS DISTINCT FROM public.assistant_owner_support(a,d) THEN RAISE EXCEPTION 'daily drift'; END IF;
 RESET ROLE;
 q:=public.assistant_queue_counts(snap);
 IF (q @> '{"intakeTotal":84,"intakeStaff":18,"intakeStaffOpen":15,"intakeStaffClosed":3,
    "intakeVerified":6,"intakeUnknown":6,"intakeOpen":54,"intakeUsage":{"without":84,"pending":0},
    "conversations":{"count":72,"turns":0}}') IS NOT TRUE
 THEN RAISE EXCEPTION 'service totals %',q; END IF;
 IF jsonb_array_length(snap->'supportAccepted') IS DISTINCT FROM 72
 OR jsonb_array_length(snap#>'{feedback,resolved}') IS DISTINCT FROM 12
 OR (snap @> '{"opened":18,"closed":3,"assigned":3,"waiting":13,"backlog":16}') IS NOT TRUE
 OR NOT EXISTS(SELECT FROM public.assistant_support_cases WHERE decision_key='422:2'
   AND snap#>'{sources,waiting}' ? id::text AND NOT (snap#>'{sources,opened}' ? id::text))
 THEN RAISE EXCEPTION 'service coverage, tickets or carryover'; END IF;
 FOR x IN SELECT i.case_id::text AS id,r.event_key AS k,c.id::text AS ticket,c.state,r.chat_id,
   f.value,jsonb_array_length(r.sources) AS articles
   FROM public.assistant_request_intake i JOIN public.assistant_replies r USING(event_key)
   LEFT JOIN public.assistant_support_cases c ON c.offer_key=i.event_key
   LEFT JOIN public.assistant_feedback_events f ON f.event_key=i.event_key AND f.kind='resolution'
   WHERE r.event_key LIKE '716:%' LOOP
   expected:=CASE WHEN x.ticket IS NOT NULL THEN 'staff' WHEN x.value=1 AND x.articles=1 THEN 'verified'
     WHEN x.value=1 THEN 'unknown' ELSE 'open' END;
   IF snap->'standaloneCases'->x.id IS DISTINCT FROM jsonb_build_object('source',x.k,'outcome',expected)
      OR snap->'intakeUsage'->x.id->>'source' IS DISTINCT FROM x.k
      OR snap->'intakeHandoffs'->>x.id IS DISTINCT FROM x.ticket
   THEN RAISE EXCEPTION 'service source %',x.k; END IF;
   IF x.ticket IS NOT NULL THEN
     bucket:=CASE WHEN (x.chat_id-30000)%30<>0 THEN 'waiting' WHEN x.chat_id<=30090 THEN 'closed' ELSE 'assigned' END;
     IF x.state<>bucket OR (snap->'sources'->bucket ? x.ticket) IS NOT TRUE
       OR (snap#>'{sources,opened}' ? x.ticket) IS NOT TRUE THEN RAISE EXCEPTION 'ticket %',x.k; END IF;
   END IF;
 END LOOP;
END $$;
SELECT 'PASS service sources 72 peers, 84 requests, 6 verified, 6 unknown, 54 open, 18 staff including 3 closed, 3 assigned, 12 waiting plus 1 carried';
