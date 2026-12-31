-- Synthetic tickets only, following the two-club consent fixture.
DO $$
DECLARE c record; messages jsonb; agent uuid:='91000000-0000-4000-8000-000000000002';
BEGIN
 FOR c IN SELECT id,club_id,chat_id-9000 AS probe FROM public.assistant_support_cases WHERE bot_id=721 LOOP
   SET LOCAL ROLE authenticated;
   PERFORM set_config('request.jwt.claim.sub',agent::text,true);
   messages:=public.assistant_case_messages(c.club_id,c.id);
   IF jsonb_array_length(messages) IS DISTINCT FROM 2
     OR (messages->0 @> jsonb_build_object('direction','staff','state','accepted','text','Desk T'||c.probe)) IS NOT TRUE
     OR (messages->1 @> jsonb_build_object('direction','customer','state','received','text','Detail T'||c.probe)) IS NOT TRUE
   THEN RAISE EXCEPTION 'timeline mismatch T%',c.probe; END IF;
   IF c.probe<>499 THEN
     PERFORM public.assistant_case_action(c.club_id,c.id,CASE WHEN c.probe=500 THEN 'return' ELSE 'close' END,
       (SELECT item->>'actionRevision' FROM jsonb_array_elements(public.assistant_inbox(c.club_id)) item
        WHERE item->>'id'=c.id::text));
   END IF;
   RESET ROLE;
 END LOOP;
END $$;
-- The earlier 422 ticket was waiting at the prior cutoff. Its take today
-- must not change the closed day's waiting count.
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; shift_by interval:=interval '24 hours';
BEGIN
 IF (current_database(),current_user) NOT IN (('vp_ai_00','vp_fixture'),('vinpoker_ops_ai_archive','postgres'))
 OR inet_server_port()<>56483
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR EXISTS(SELECT FROM pg_extension WHERE extname='pg_net')
 THEN RAISE EXCEPTION 'disposable PG17 only'; END IF;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES(a,'91000000-0000-4000-8000-000000000001',721,87,clock_timestamp());
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 IF NOT public.assistant_daily_schedule(a,true) THEN RAISE EXCEPTION 'missing owner schedule'; END IF;
 SET LOCAL ROLE service_role;
 IF NOT public.assistant_owner_subscribe(a,723,87,true,101,721,ceil(extract(epoch FROM clock_timestamp()))::bigint) THEN RAISE EXCEPTION 'missing owner subscription'; END IF;
 RESET ROLE;
 UPDATE public.assistant_support_cases SET opened_at=opened_at-shift_by,closed_at=closed_at-shift_by WHERE bot_id=721;
 UPDATE public.assistant_case_events SET happened_at=happened_at-shift_by
 WHERE case_id IN (SELECT id FROM public.assistant_support_cases WHERE bot_id=721);
 UPDATE public.assistant_case_inbound SET received_at=received_at-shift_by
 WHERE case_id IN (SELECT id FROM public.assistant_support_cases WHERE bot_id=721);
 UPDATE public.assistant_staff_outbox SET queued_at=queued_at-shift_by,claimed_at=claimed_at-shift_by,finished_at=finished_at-shift_by
 WHERE case_id IN (SELECT id FROM public.assistant_support_cases WHERE bot_id=721);
 UPDATE public.assistant_replies SET queued_at=queued_at-shift_by,claimed_at=claimed_at-shift_by,finished_at=finished_at-shift_by
 WHERE event_key LIKE '721:%';
END $$;
-- A scheduled tick starts in a new statement after the opt-in was committed.
SELECT current_database()='vinpoker_ops_ai_archive' AS vp_archive_ticks \gset
\if :vp_archive_ticks
-- Synthetic receipts for this archived club only. No model provider is called.
INSERT INTO public.assistant_model_calls(request_id,club_id,business_day,dept,model,reserved,actual,settled_at)
SELECT gen_random_uuid(),s.club_id,(statement_timestamp() AT TIME ZONE s.timezone)::date-1,
  x.dept,'test-model',x.reserved,x.actual,CASE WHEN x.actual IS NOT NULL THEN now() END
FROM public.club_settings s CROSS JOIN (VALUES ('concierge',10,12),('concierge',25,20),
  ('staff',18,NULL),('marketing',15,0)) x(dept,reserved,actual)
WHERE s.club_id='92000000-0000-4000-8000-000000000001';
UPDATE public.assistant_daily_optins SET digest_v2_enabled=true WHERE club_id='92000000-0000-4000-8000-000000000001';
\i tests/assistant/archive-schedule-ticks.pg17.sql
\endif
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; d date; snap jsonb;
 old_ticket uuid; c record; bucket text; failure text;
BEGIN
 SELECT (statement_timestamp() AT TIME ZONE timezone)::date-1 INTO STRICT d FROM public.club_settings WHERE club_id=a;
 SELECT id INTO STRICT old_ticket FROM public.assistant_support_cases WHERE decision_key='422:2';
 IF current_database()='vp_ai_00' THEN PERFORM public.assistant_run_daily(); END IF;
 IF current_database()='vinpoker_ops_ai_archive' THEN
   SELECT error_code INTO failure FROM public.assistant_daily_failures WHERE club_id=a AND business_day=d;
   IF FOUND THEN RAISE EXCEPTION 'daily tick failed %',failure; END IF;
 END IF;
 SELECT report INTO STRICT snap FROM public.assistant_owner_support_days WHERE club_id=a AND business_day=d;
 IF (snap#>'{sources,waiting}' ? old_ticket::text) IS NOT TRUE OR snap#>'{sources,opened}' ? old_ticket::text
 THEN RAISE EXCEPTION 'carryover mismatch'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 IF snap IS DISTINCT FROM public.assistant_owner_support(a,d) THEN RAISE EXCEPTION 'scheduled report drift'; END IF;
 IF public.assistant_owner_support(a,d) IS DISTINCT FROM snap THEN RAISE EXCEPTION 'report drift'; END IF;
 RESET ROLE;
 IF (snap @> '{"opened":12,"closed":10,"backlog":3,"waiting":2,"assigned":1,"uncertainStaff":0,"verifiedCases":{}}') IS NOT TRUE
 OR snap->'verifiedCases' IS DISTINCT FROM '{}'::jsonb OR jsonb_array_length(snap->'assignments') IS DISTINCT FROM 23
 OR jsonb_array_length(snap#>'{timing,cases}') IS DISTINCT FROM 12 OR snap::text ~ '(Detail|Desk) T'
 THEN RAISE EXCEPTION 'staff totals %',snap->'sources'; END IF;
 FOR c IN SELECT id,chat_id-9000 AS probe FROM public.assistant_support_cases WHERE bot_id=721 LOOP
   bucket:=CASE c.probe WHEN 499 THEN 'assigned' WHEN 500 THEN 'waiting' ELSE 'closed' END;
   IF (snap#>ARRAY['sources',bucket] ? c.id::text) IS NOT TRUE
   OR (snap#>'{sources,opened}' ? c.id::text) IS NOT TRUE
   OR NOT EXISTS(
     SELECT FROM jsonb_array_elements(snap#>'{timing,cases}') t
     JOIN public.assistant_staff_outbox o ON o.case_id=c.id AND o.request_id::text=t->>'request_id'
     JOIN jsonb_array_elements(snap->'assignments') e ON e->>'ticket'=c.id::text AND e->>'id'=t->>'take_id'
     WHERE t->>'id'=c.id::text AND e->>'action'='take' AND e->>'actor'=o.actor::text
     AND o.actor='91000000-0000-4000-8000-000000000002' AND o.state='accepted' AND o.message_id>0
     AND (t->>'take_seconds')::numeric>=0 AND (t->>'reply_seconds')::numeric>=(t->>'take_seconds')::numeric
     AND CASE WHEN bucket='closed' THEN (t->>'close_seconds')::numeric>=(t->>'reply_seconds')::numeric
         ELSE t->>'close_seconds' IS NULL END)
   THEN RAISE EXCEPTION 'receipt mismatch T%',c.probe; END IF;
 END LOOP;
 -- Archive only. Of ten closed cases, eight lack active time. One of the
 -- other two has no matching manual sample because the difficulty differs.
 IF current_database()='vinpoker_ops_ai_archive' THEN
   SET LOCAL ROLE authenticated;
   PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
   IF public.assistant_sla_queue(a) ?| ARRAY['openCases','unknownStaff','live'] THEN RAISE EXCEPTION 'owner backlog exposed to agent'; END IF;
   PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000003',true);
   BEGIN
     PERFORM public.assistant_sla_queue(a);
     RAISE EXCEPTION 'other club owner read queue';
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
   PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
   RESET ROLE;
   -- Historical intake, uncertain delivery and verified FAQ. Only the first remains open.
   INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,queued_at,finished_at,message_id)
   SELECT '731:'||n,a,9800+n,'vi','[{"id":"fixture","version":1}]',false,
     CASE WHEN n=2 THEN 'unknown' ELSE 'accepted' END,now()-interval '3 days',now()-interval '2 days',
     CASE WHEN n<>2 THEN 800+n END FROM generate_series(1,3) n;
   INSERT INTO public.assistant_request_intake(event_key) VALUES('731:1'),('731:2'),('731:3');
   INSERT INTO public.assistant_feedback_events(event_key,kind,value,received_at)
     VALUES('731:3','resolution',1,now()-interval '1 day');
   INSERT INTO public.assistant_verified_cases(event_key) VALUES('731:3');
   SET LOCAL ROLE authenticated;
   snap:=public.assistant_sla_queue(a)->'live';
   IF (snap->>'staff')::int IS DISTINCT FROM 3 OR
      (snap->>'total')::int IS DISTINCT FROM (snap->>'ai')::int+3 OR
      (snap->'requests' @> '[{"source":"731:1","status":"open"},{"source":"731:2","status":"review"}]') IS NOT TRUE OR
      EXISTS(SELECT FROM jsonb_array_elements(snap->'requests') x
        WHERE x->>'source' LIKE '722:%' OR x->>'source' IN ('731:3','422:1')
        OR x->>'source' ~ '^721:(489|49[0-9]|500)$')
   THEN RAISE EXCEPTION 'live backlog mixed scope, verified or handed-off request'; END IF;
   RESET ROLE;
   FOR c IN SELECT s.id,s.chat_id-9488 AS difficulty,r.locale
     FROM public.assistant_support_cases s JOIN public.assistant_replies r ON r.event_key=s.offer_key
     WHERE s.club_id=a AND s.bot_id=721 AND s.chat_id IN (9489,9490) LOOP
     SET LOCAL ROLE authenticated;
     IF NOT public.assistant_record_work(a,c.id,'other',c.difficulty::integer,60,10,NULL,NULL)
     THEN RAISE EXCEPTION 'missing staff measurement'; END IF;
     IF c.difficulty=1 AND NOT public.assistant_record_work(a,gen_random_uuid(),'other',1,300,NULL,d-1,c.locale)
     THEN RAISE EXCEPTION 'missing manual sample'; END IF;
     RESET ROLE;
   END LOOP;
 END IF;
END $$;
SELECT 'PASS owner day 12 new staff cases, 10 closed, one assigned, two waiting with carryover, 12 linked receipts and zero AI resolutions';
SELECT 'PASS T'||(c.chat_id-9000)||' '||r.locale||' consent, refusal, staff receipt and Owner day checked'
 FROM public.assistant_support_cases c
 JOIN public.assistant_replies r ON r.event_key=c.offer_key AND r.club_id=c.club_id AND r.chat_id=c.chat_id
 JOIN public.assistant_replies other ON other.chat_id=c.chat_id AND other.club_id<>c.club_id
   AND other.offer_key='722:'||(c.chat_id-9000) AND other.support_outcome='declined' AND other.state='accepted'
 WHERE c.bot_id=721 AND c.chat_id BETWEEN 9489 AND 9500
   AND EXISTS(SELECT FROM public.assistant_staff_outbox s WHERE s.case_id=c.id AND s.state='accepted')
 ORDER BY c.chat_id;
