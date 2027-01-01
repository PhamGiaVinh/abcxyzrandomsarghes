-- Disposable service matrix only. Keep the receipt chain intact while simulating the next morning.
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 owner_id uuid:='91000000-0000-4000-8000-000000000001';
 inbox jsonb; other_inbox jsonb; ticket record; item jsonb; msg bigint;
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
   -- Only the handoff has no feedback keyboard. Real button callbacks ran through PostgREST.
   msg:=30000+(30*i+30)*10+5;
   IF public.assistant_feedback(a,716,30000+30*i+30,msg,'yes') IS DISTINCT FROM false
   THEN RAISE EXCEPTION 'handoff feedback T%',30*i+30; END IF;
 END LOOP;
 RESET ROLE;
 IF (SELECT count(*) FROM public.assistant_feedback_events WHERE event_key LIKE '716:%')<>30
 OR EXISTS (
   SELECT FROM generate_series(0,5) i CROSS JOIN (VALUES
     (250,'resolution',1),(250,'rating',5),(264,'resolution',1),(270,'resolution',0),(270,'rating',2)
   ) expected(offset_id,kind,score)
   LEFT JOIN public.assistant_feedback_events f ON f.event_key='716:'||(30000+300*i+offset_id)
     AND f.kind=expected.kind
   WHERE f.value IS DISTINCT FROM expected.score
 ) THEN RAISE EXCEPTION 'feedback callback receipts'; END IF;
 UPDATE public.assistant_support_cases SET opened_at=opened_at-interval '24 hours',closed_at=closed_at-interval '24 hours' WHERE bot_id=716;
 UPDATE public.assistant_case_events SET happened_at=happened_at-interval '24 hours'
 WHERE case_id IN (SELECT id FROM public.assistant_support_cases WHERE bot_id=716);
 UPDATE public.assistant_replies SET queued_at=queued_at-interval '24 hours',claimed_at=claimed_at-interval '24 hours',
   finished_at=finished_at-interval '24 hours' WHERE event_key LIKE '716:%';
 UPDATE public.assistant_feedback_events SET received_at=received_at-interval '24 hours' WHERE event_key LIKE '716:%';
END $$;

BEGIN;
CREATE TEMP TABLE probe(club_id uuid,report jsonb);
CREATE TRIGGER verify BEFORE INSERT ON probe FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_verified_cases();
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; t timestamptz:=now()-interval '1 minute'; res jsonb;
BEGIN
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,queued_at,finished_at,message_id,feedback_invited)
 SELECT '718:'||i,a,40000+i,'vi',CASE i
 WHEN 1 THEN '[{"id":"svc-menu","version":1},{"id":"svc-menu","version":1}]'::jsonb
 WHEN 2 THEN '[{"id":"svc-menu","version":99},{"id":"svc-policy","version":1}]'::jsonb
 ELSE '[{"id":"svc-room","version":1},{"id":"svc-menu","version":1},{"id":"svc-policy","version":1}]'::jsonb END,false,'accepted',t,t+interval '1 second',i,i<>3 FROM generate_series(1,6) i;
 INSERT INTO public.assistant_request_intake(event_key) SELECT '718:'||i FROM generate_series(1,6) i WHERE i<>4;
 INSERT INTO public.assistant_feedback_events SELECT '718:'||i,'resolution',1,
   t+CASE WHEN i=6 THEN interval '1 day' ELSE interval '2 seconds' END FROM generate_series(1,6) i;
 INSERT INTO probe VALUES(a,jsonb_build_object('start',t,'endExclusive',t+interval '1 day',
   'feedback',jsonb_build_object('resolved',jsonb_build_array('718:1','718:2','718:3','718:4','718:5','718:6'))))
 RETURNING report INTO res;
 IF (SELECT array_agg(value) FROM jsonb_each_text(res->'verifiedCases')) IS DISTINCT FROM ARRAY['718:5']
 OR res->'verifiedSources' IS DISTINCT FROM '{"718:5":[{"id":"svc-room","version":1},{"id":"svc-menu","version":1},{"id":"svc-policy","version":1}]}'::jsonb THEN RAISE EXCEPTION 'multi evidence eligibility'; END IF;
END $$;
CREATE TEMP TABLE guest_probe(club_id uuid,report jsonb);
CREATE TRIGGER a BEFORE INSERT ON guest_probe FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_lookups();
CREATE TRIGGER b BEFORE INSERT ON guest_probe FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_telegram_served();
CREATE TRIGGER c BEFORE INSERT ON guest_probe FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_guest_reach();
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; actor_id uuid:='91000000-0000-4000-8000-000000000001';
 t timestamptz; bound uuid; receipt uuid; res jsonb;
BEGIN
 SELECT queued_at INTO STRICT t FROM public.assistant_replies WHERE event_key='718:1';
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at,revoked_at)
 VALUES(a,actor_id,718,40001,t,t+interval '2 seconds');
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at,revoked_at)
 VALUES(a,actor_id,718,40002,t+interval '3 seconds',t+interval '8 seconds') RETURNING id INTO bound;
 INSERT INTO public.assistant_lookup_receipts(club_id,binding,bot,update_id,message_id,kind,recorded_at)
 VALUES(a,bound,718,1,1,'ticket',t+interval '5 seconds') RETURNING id INTO receipt;
 INSERT INTO guest_probe VALUES(a,jsonb_build_object('start',t,'endExclusive',t+interval '10 seconds',
   'activity','{"answers":["718:1","718:2"],"offers":[],"decisions":[],"clarifications":[]}'::jsonb))
 RETURNING report->'guestReach' INTO res;
 IF res->'unlinked' IS DISTINCT FROM '[["718:2"]]'::jsonb OR jsonb_array_length(res->'linked')<>1
 OR jsonb_array_length(res#>'{linked,0}')<>2 OR NOT (res#>'{linked,0}' ? '718:1' AND res#>'{linked,0}' ? receipt::text)
 THEN RAISE EXCEPTION 'relinked lookup or retroactive match'; END IF;
END $$;
ROLLBACK;

DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; d date; snap jsonb; q jsonb; x record; bucket text; expected text;
 deadline timestamptz; finished timestamptz; peer bigint; binding uuid; original uuid; current_ticket uuid;
 roots uuid[]:='{}';
BEGIN
 SELECT (statement_timestamp() AT TIME ZONE timezone)::date-1 INTO STRICT d FROM public.club_settings WHERE club_id=a;
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,queued_at,finished_at,message_id,feedback_invited)
 SELECT '719:'||i,CASE WHEN i=4 THEN '92000000-0000-4000-8000-000000000002'::uuid ELSE a END,
   41000+i,'vi','[{"id":"svc-menu","version":1}]',false,CASE WHEN i=2 THEN 'unknown' ELSE 'accepted' END,
   now()-interval '3 days',now()-interval '3 days'+interval '1 second',nullif(i,2),i<>2
 FROM generate_series(1,4) i;
 INSERT INTO public.assistant_request_intake(event_key) SELECT '719:'||i FROM generate_series(1,4) i;
 -- A star received today on a previous invitation affects CSAT only.
 INSERT INTO public.assistant_feedback_events SELECT '719:1','rating',1,
   (d+time '08:00') AT TIME ZONE timezone FROM public.club_settings WHERE club_id=a;
 INSERT INTO public.assistant_feedback_events SELECT '719:3','resolution',1,
   ((d+1)+time '06:00') AT TIME ZONE timezone FROM public.club_settings WHERE club_id=a;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at,revoked_at)
 SELECT a,'91000000-0000-4000-8000-000000000001',716,min(chat_id),min(queued_at)-interval '1 minute',max(finished_at)+interval '1 minute'
 FROM public.assistant_replies WHERE event_key LIKE '716:%' AND state='accepted' AND club_id=a;
 -- Closed historical cases must not inflate today's intake or backlog.
 SELECT (d+time '06:00') AT TIME ZONE timezone INTO STRICT deadline FROM public.club_settings WHERE club_id=a;
 FOR i IN 1..4 LOOP
   peer:=42000+least(i,3);
   finished:=deadline-interval '168 hours'+CASE WHEN i=4 THEN interval '2 hours' ELSE interval '0' END;
   INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,queued_at,finished_at,message_id,feedback_invited,support_outcome,offer_key)
   SELECT '720:'||(10*i+n),a,peer,'vi','[]',n=1,'accepted',finished-interval '32 minutes'+n*interval '10 seconds',
     finished-interval '31 minutes'+n*interval '10 seconds',10*i+n,false,
     CASE WHEN n=2 THEN 'waiting' END,CASE WHEN n=2 THEN '720:'||(10*i+1) END
   FROM generate_series(1,2) n;
   INSERT INTO public.assistant_support_cases(club_id,bot_id,chat_id,offer_key,decision_key,opened_at,state,closed_at)
   VALUES(a,720,peer,'720:'||(10*i+1),'720:'||(10*i+2),finished-interval '30 minutes','closed',finished)
   RETURNING id INTO current_ticket;
   INSERT INTO public.assistant_case_events(case_id,actor,action,happened_at)
   VALUES(current_ticket,'91000000-0000-4000-8000-000000000002','close',finished);
   IF i<4 THEN
     roots:=array_append(roots,current_ticket);
     INSERT INTO auth.users(id) VALUES(('91000000-0000-4000-8000-00000000009'||i)::uuid);
     INSERT INTO public.assistant_links(club_id,actor,bot,chat,created_at,confirmed_at,revoked_at)
     VALUES(a,('91000000-0000-4000-8000-00000000009'||i)::uuid,720,peer,finished-interval '2 hours',
       finished-interval '1 hour',deadline-CASE WHEN i=1 THEN interval '1 microsecond' ELSE interval '0' END)
     RETURNING id INTO binding;
     original:=current_ticket;
   ELSE
     INSERT INTO public.assistant_case_followups(ticket,previous,binding,recorded_at)
     VALUES(current_ticket,original,binding,finished-interval '15 minutes');
   END IF;
 END LOOP;
 PERFORM public.assistant_run_daily();
 IF public.assistant_run_daily()<>0 THEN RAISE EXCEPTION 'daily replay'; END IF;
 SELECT report INTO STRICT snap FROM public.assistant_owner_support_days WHERE club_id=a AND business_day=d AND revision=1;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 IF snap IS DISTINCT FROM public.assistant_owner_support(a,d) THEN RAISE EXCEPTION 'daily drift'; END IF;
 RESET ROLE;
 q:=public.assistant_queue_counts(snap);
 IF snap->'staffReopen7' IS DISTINCT FROM jsonb_build_object(
   'eligible',jsonb_build_array(least(roots[2],roots[3]),greatest(roots[2],roots[3])),
   'unobserved',jsonb_build_array(roots[1]),'reopened',jsonb_build_object(original::text,current_ticket))
 OR (q @> '{"reopenEligible":2,"reopened":1,"reopenExcluded":1}') IS NOT TRUE
 THEN RAISE EXCEPTION 'seven-day service observation mismatch'; END IF;
 IF (q @> '{"aiOpen":56,"aiReview":1,"backlog":16}') IS NOT TRUE
 OR (SELECT jsonb_object_agg(value->>'source',value->>'status') FROM jsonb_each(snap->'aiBacklog')
     WHERE value->>'carried'='true') IS DISTINCT FROM '{"719:1":"open","719:2":"review","719:3":"open"}'::jsonb
 OR public.assistant_queue_counts(snap-'aiBacklog') ? 'aiOpen'
 THEN RAISE EXCEPTION 'club backlog %',q; END IF;
 IF (q @> '{"intakeTotal":84,"intakeStaff":18,"intakeStaffOpen":15,"intakeStaffClosed":3,
    "intakeVerified":12,"intakeUnknown":0,"intakeOpen":54,"intakeUsage":{"without":84,"pending":0},
    "conversations":{"count":72,"turns":0}}') IS NOT TRUE
 THEN RAISE EXCEPTION 'service totals %',q; END IF;
 IF jsonb_array_length(snap#>'{guestReach,linked}') IS DISTINCT FROM 1
 OR jsonb_array_length(snap#>'{guestReach,unlinked}') IS DISTINCT FROM 71
 OR (snap->'guestReach')::text LIKE '%91000000-%' THEN RAISE EXCEPTION 'guest coverage'; END IF;
 IF jsonb_array_length(snap->'supportAccepted') IS DISTINCT FROM 72
 OR jsonb_array_length(snap#>'{feedback,resolved}') IS DISTINCT FROM 12
 OR jsonb_array_length(snap#>'{feedback,unresolved}') IS DISTINCT FROM 6
 OR (snap#>>'{feedback,csat}')::numeric IS DISTINCT FROM 3.31
 OR (SELECT count(*) FROM jsonb_object_keys(snap#>'{feedback,ratings}'))<>13
 OR snap#>>'{feedback,ratings,719:1}' IS DISTINCT FROM '1'
 OR EXISTS(SELECT FROM public.assistant_feedback_events f WHERE f.event_key LIKE '716:%' AND
   CASE WHEN f.kind='rating' THEN (snap#>ARRAY['feedback','ratings',f.event_key]) IS DISTINCT FROM to_jsonb(f.value)
   ELSE (snap->'feedback'->(CASE WHEN f.value=1 THEN 'resolved' ELSE 'unresolved' END) ? f.event_key) IS NOT TRUE END)
 OR (snap @> '{"opened":18,"closed":3,"assigned":3,"waiting":13,"backlog":16}') IS NOT TRUE
 OR NOT EXISTS(SELECT FROM public.assistant_support_cases WHERE decision_key='422:2'
   AND snap#>'{sources,waiting}' ? id::text AND NOT (snap#>'{sources,opened}' ? id::text))
 THEN RAISE EXCEPTION 'service coverage, tickets or carryover'; END IF;
 IF snap->'invitations' IS DISTINCT FROM (
   SELECT jsonb_build_object('sent',jsonb_agg(k ORDER BY k),'unknown','[]'::jsonb,
     'confirmed',jsonb_agg(k ORDER BY k) FILTER(WHERE off IN (250,264)),
     'unresolved',jsonb_agg(k ORDER BY k) FILTER(WHERE off=270),
     'rated',jsonb_agg(k ORDER BY k) FILTER(WHERE off IN (250,270)))
   FROM (SELECT '716:'||(30000+300*i+off) AS k,off FROM generate_series(0,5) i
     CROSS JOIN (VALUES(250),(260),(264),(270)) AS offsets(off)) keys
 ) THEN RAISE EXCEPTION 'service invitation mismatch %',snap->'invitations'; END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(snap->'verifiedSources')) IS DISTINCT FROM 6 THEN RAISE EXCEPTION 'multi count'; END IF;
 FOR x IN SELECT i.case_id::text AS id,r.event_key AS k,c.id::text AS ticket,c.state,r.chat_id,
   f.value,jsonb_array_length(r.sources) AS articles
   FROM public.assistant_request_intake i JOIN public.assistant_replies r USING(event_key)
   LEFT JOIN public.assistant_support_cases c ON c.offer_key=i.event_key
   LEFT JOIN public.assistant_feedback_events f ON f.event_key=i.event_key AND f.kind='resolution'
   WHERE r.event_key LIKE '716:%' LOOP
   expected:=CASE WHEN x.ticket IS NOT NULL THEN 'staff' WHEN x.value=1 THEN 'verified' ELSE 'open' END;
   IF snap->'verifiedSources'->x.k IS DISTINCT FROM
      (CASE WHEN x.value=1 AND x.articles=3 THEN '[{"id":"svc-room","version":1},{"id":"svc-menu","version":1},{"id":"svc-policy","version":1}]'::jsonb END)
      OR snap->'standaloneCases'->x.id IS DISTINCT FROM jsonb_build_object('source',x.k,'outcome',expected)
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
SELECT 'PASS 24 invitations, 12 confirmed, 6 unresolved, 12 rated, one late star among 13 daily ratings, CSAT 3.31';
SELECT 'PASS service sources 72 peers, 84 requests, 12 verified, 0 unknown, 54 open, 18 staff including 3 closed, 3 assigned, 12 waiting plus 1 carried';
