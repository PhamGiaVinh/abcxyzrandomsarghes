-- This reduced fixture has no private lookup source. Use actual support
-- receipts without treating the queue size as the number served.
\i supabase/pending-migrations/20270130000032_assistant_support_accepted.sql
-- Only the disposable customer events move to the preceding business day.
DO $$
DECLARE b uuid:='92000000-0000-4000-8000-000000000002'; n int; due date; snap jsonb; q jsonb; sample jsonb; ticket text;
BEGIN
 IF current_database()<>'vp_ai_00' OR current_user<>'vp_fixture' OR inet_server_port()<>56483
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR EXISTS(SELECT FROM pg_extension WHERE extname='pg_net')
 THEN RAISE EXCEPTION 'isolated cluster required'; END IF;
 -- Reject changed source, wrong peer, stale parent and attempts to relink a duplicate.
 BEGIN
   PERFORM public.assistant_queue_reply(b,'712:4000',702,'en','[{"id":"other","version":1}]',false,111,151);
   PERFORM public.assistant_queue_reply(b,'712:4001',704,'en','[{"id":"switch-air","version":1}]',false,111,151);
   PERFORM public.assistant_queue_reply(b,'712:4000',702,'en','[{"id":"switch-air","version":1}]',false,111,151);
   UPDATE public.assistant_replies SET finished_at=now()-interval '31 minutes' WHERE event_key='712:1005';
   PERFORM public.assistant_queue_reply(b,'712:4002',702,'en','[{"id":"switch-air","version":1}]',false,111,151);
   IF EXISTS(SELECT FROM public.assistant_direct_turns WHERE event_key LIKE '712:4%')
   THEN RAISE EXCEPTION 'invalid turn attached'; END IF;
   RAISE SQLSTATE 'P0099';
 EXCEPTION WHEN SQLSTATE 'P0099' THEN NULL; END;
 FOR n IN 1..2 LOOP
   IF (SELECT count(*) FROM public.assistant_replies WHERE split_part(event_key,':',1)=(710+n)::text
     AND club_id=('92000000-0000-4000-8000-00000000000'||n)::uuid AND state='accepted')<>26
   OR (SELECT count(*) FROM public.assistant_request_intake WHERE split_part(event_key,':',1)=(710+n)::text)<>6
   OR (SELECT count(DISTINCT r.locale) FROM public.assistant_request_intake i JOIN public.assistant_replies r USING(event_key)
     WHERE split_part(event_key,':',1)=(710+n)::text AND r.sources='[{"id":"switch-air","version":1}]'
     AND r.feedback_invited AND r.chat_id%2=0)<>6
   OR (SELECT count(*) FROM public.assistant_feedback_events WHERE split_part(event_key,':',1)=(710+n)::text
     AND kind='resolution' AND value=1)<>3 THEN RAISE EXCEPTION 'receipt mismatch for %',n; END IF;
 END LOOP;
 SELECT (statement_timestamp() AT TIME ZONE timezone)::date-1 INTO STRICT due FROM public.club_settings WHERE club_id=b;
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff)
 VALUES ('712:5000',b,799,'vi','[]',true);
 UPDATE public.assistant_replies SET queued_at=queued_at-interval '24 hours', claimed_at=claimed_at-interval '24 hours',
   finished_at=finished_at-interval '24 hours' WHERE split_part(event_key,':',1) IN ('711','712');
 UPDATE public.assistant_feedback_events SET received_at=received_at-interval '24 hours'
   WHERE split_part(event_key,':',1) IN ('711','712');
 -- Synthetic charges for 712:1001, 1005, 1009 and 711:1001 using budgetSelector IDs.
 INSERT INTO public.assistant_model_calls(request_id,club_id,dept,model,business_day,
  reserved,actual,started_at,settled_at,prompt_nano,completion_nano,prompt_tokens,completion_tokens)
 SELECT id::uuid,club,'concierge','fixture',due-1,100,micros,now()-interval '40 hours',
  now()-interval '39 hours',1000,2000,micros,0
 FROM (VALUES
 ('89970ff2ba9787b692dbedc83032bf67',b,7),
 ('5832c7eaa7408f84b8025f8b46670158',b,4),
 ('8c2b0f8647a389248610b134633d0933',b,10),
 ('0db21ebe981c87a6956d3dd986ec722d',b,3),
 ('8a02f28690188659a4889f5168efb49e',b,0),
 ('11608ed997ae8ab8aa534709c13a7ea5','92000000-0000-4000-8000-000000000001'::uuid,99)
 ) x(id,club,micros);
 IF public.assistant_run_daily()<>1 THEN RAISE EXCEPTION 'missing daily job'; END IF;
 IF public.assistant_run_daily()<>0 THEN RAISE EXCEPTION 'duplicate daily job'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 snap:=public.assistant_owner_support(b,due);
 RESET ROLE;
 q:=public.assistant_queue_counts(snap);
 IF q->'conversations' IS DISTINCT FROM '{"count":6,"turns":2}'::jsonb
 OR public.assistant_queue_counts(snap-'chatDay') ? 'conversations'
 OR public.assistant_queue_counts(snap-'directTurns') ? 'conversations'
 OR public.assistant_queue_counts(jsonb_set(snap,'{chatDay,roots}','{}')) ? 'conversations'
 OR EXISTS(SELECT FROM jsonb_each_text(snap#>'{chatDay,roots}') WHERE key<>value)
 OR EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) actor
    WHERE has_function_privilege(actor,'public.assistant_snapshot_chat_day()','EXECUTE')
      OR has_function_privilege(actor,'public.assistant_queue_before_chat_day(jsonb)','EXECUTE'))
 THEN RAISE EXCEPTION 'conversation coverage or grants'; END IF;
 -- Reuse synthetic messages in an isolated subtransaction, never edit a frozen report.
 BEGIN
   CREATE TEMP TABLE chat_probe(club_id uuid,report jsonb);
   CREATE TRIGGER chat_probe_capture BEFORE INSERT ON chat_probe FOR EACH ROW
     EXECUTE FUNCTION public.assistant_snapshot_chat_day();
   UPDATE public.assistant_replies SET chat_id=700 WHERE event_key='712:1009' AND club_id=b;
   INSERT INTO chat_probe VALUES(b,snap) RETURNING report INTO sample;
   IF public.assistant_queue_counts(sample)->'conversations' IS DISTINCT FROM '{"count":5,"turns":2}'::jsonb
   THEN RAISE EXCEPTION 'two requests on one Telegram chat'; END IF;
   INSERT INTO chat_probe VALUES('92000000-0000-4000-8000-000000000001',snap) RETURNING report INTO sample;
   IF sample ? 'chatDay' THEN RAISE EXCEPTION 'other club chat mapping'; END IF;
   INSERT INTO chat_probe VALUES(b,snap-'directTurns') RETURNING report INTO sample;
   IF sample ? 'chatDay' THEN RAISE EXCEPTION 'lost linked turns'; END IF;
   RAISE SQLSTATE 'P0099';
 EXCEPTION WHEN SQLSTATE 'P0099' THEN NULL; END;
 IF (q @> '{"intakeTotal":6,"intakeVerified":3,"intakeStaff":0,"intakeOpen":3,"intakeUnknown":0}') IS NOT TRUE
 OR jsonb_array_length(snap#>'{activity,contacts}') IS DISTINCT FROM 13
 OR snap#>'{activity,unconfirmed}' IS DISTINCT FROM '["712:5000"]'::jsonb
 OR snap ? 'telegramServed'
 OR snap->'supportAccepted' IS DISTINCT FROM (
   SELECT jsonb_agg(first_key ORDER BY first_key) FROM (
     SELECT min(event_key) AS first_key FROM public.assistant_replies
     WHERE club_id=b AND state='accepted' AND message_id>0 AND chat_id BETWEEN 700 AND 711
     GROUP BY chat_id
   ) recipients)
 OR jsonb_array_length(snap->'supportAccepted') IS DISTINCT FROM 12
 OR jsonb_array_length(snap#>'{activity,clarifications}') IS DISTINCT FROM 12
 OR jsonb_array_length(snap#>'{activity,answers}') IS DISTINCT FROM 14
 OR (SELECT count(*) FROM jsonb_each(snap->'standaloneCases') c
   JOIN public.assistant_request_intake i ON i.case_id::text=c.key AND i.event_key=c.value->>'source'
   JOIN public.assistant_replies r ON r.event_key=i.event_key AND r.club_id=b AND r.event_key LIKE '712:%'
   WHERE c.value->>'outcome'=CASE WHEN r.chat_id%4=0 THEN 'verified' ELSE 'open' END)<>6
 THEN RAISE EXCEPTION 'daily source or count mismatch %',q; END IF;
 IF q->'directTurns' IS DISTINCT FROM '{"turns":2,"threads":1,"pending":0,"micros":"11","usage":{"without":4,"unknown":0,"verifiedPending":0,"verifiedMicros":"10"}}'::jsonb
 OR snap#>>'{directTurns,712:3000,parent}' IS DISTINCT FROM '712:1005'
 OR snap#>>'{directTurns,712:3001,parent}' IS DISTINCT FROM '712:3000'
 OR (SELECT count(*) FROM public.assistant_direct_turns)<>4
 OR has_table_privilege('service_role','public.assistant_direct_turns','SELECT')
 OR has_function_privilege('authenticated','public.assistant_queue_reply(uuid,text,bigint,text,jsonb,boolean,bigint,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'incorrect turn attribution %',q; END IF;
 IF q->'intakeUsage' IS DISTINCT FROM '{"cases":6,"verified":3,"without":4,"pending":0,
     "verifiedPending":0,"micros":"13","verifiedMicros":"10"}'::jsonb
 OR public.assistant_queue_counts(snap-'intakeUsage') ? 'intakeUsage'
 OR has_function_privilege('authenticated','public.assistant_queue_counts(jsonb)','EXECUTE')
 OR has_function_privilege('service_role','public.assistant_queue_before_usage(jsonb)','EXECUTE')
 THEN RAISE EXCEPTION 'case costs or grants %',q; END IF;
 IF EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) role_name
   WHERE has_function_privilege(role_name,'public.assistant_queue_before_linked_usage(jsonb)','EXECUTE')
      OR has_function_privilege(role_name,'public.assistant_queue_counts(jsonb)','EXECUTE'))
 THEN RAISE EXCEPTION 'unexpected queue grants'; END IF;
 SELECT key INTO STRICT ticket FROM jsonb_each(snap->'intakeUsage')
 WHERE value->>'state'='no_hold' AND snap->'standaloneCases'->key->>'outcome'='verified' LIMIT 1;
 sample:=jsonb_set(jsonb_set(jsonb_set(snap,'{directTurns,712:3000,case}',to_jsonb(ticket)),
   '{directTurns,712:3001,case}',to_jsonb(ticket)),'{directTurns,712:3000,parent}',snap->'intakeUsage'->ticket->'source');
 IF public.assistant_queue_counts(sample)#>'{directTurns,usage}' IS DISTINCT FROM
   '{"without":3,"unknown":0,"verifiedPending":0,"verifiedMicros":"21"}'::jsonb
 THEN RAISE EXCEPTION 'verified turns'; END IF;
 sample:=jsonb_set(jsonb_set(sample,'{directTurns,712:3001,state}','"pending"'),'{directTurns,712:3001,micros}','null');
 IF public.assistant_queue_counts(sample)#>'{directTurns,usage}' IS DISTINCT FROM
   '{"without":3,"unknown":0,"verifiedPending":1,"verifiedMicros":null}'::jsonb
 THEN RAISE EXCEPTION 'pending verified with known use'; END IF;
 sample:=jsonb_set(jsonb_set(sample,'{directTurns,712:3000,state}','"pending"'),'{directTurns,712:3000,micros}','null');
 IF public.assistant_queue_counts(sample)#>'{directTurns,usage}' IS DISTINCT FROM
   '{"without":3,"unknown":1,"verifiedPending":1,"verifiedMicros":null}'::jsonb
 OR public.assistant_queue_counts(jsonb_set(sample,'{directTurns,712:3000,parent}','"712:3001"')) ? 'directTurns'
 OR public.assistant_queue_counts(jsonb_set(sample,'{directTurns,712:3000,request}',snap->'intakeUsage'->ticket->'request')) ? 'directTurns'
 THEN RAISE EXCEPTION 'pending, cycle or duplicate receipt'; END IF;
 SELECT key INTO STRICT ticket FROM jsonb_each(snap->'intakeUsage') WHERE value->>'source'='712:1005';
 sample:=jsonb_set(jsonb_set(snap,ARRAY['intakeUsage',ticket,'state'],'"pending"'),
   ARRAY['intakeUsage',ticket,'micros'],'null');
 IF (public.assistant_queue_counts(sample)->'intakeUsage' @>
    '{"pending":1,"micros":null,"verifiedMicros":"10"}') IS NOT TRUE
 OR public.assistant_queue_counts(snap#-ARRAY['intakeUsage',ticket]) ? 'intakeUsage'
 OR public.assistant_queue_counts(jsonb_set(snap,ARRAY['intakeUsage',ticket,'source'],'"711:1005"')) ? 'intakeUsage'
 THEN RAISE EXCEPTION 'coverage mismatch'; END IF;
 INSERT INTO public.assistant_model_calls(request_id,club_id,dept,model,business_day,reserved)
 VALUES('791883a0ff088328a0d8dcd3dab682f4',b,'concierge','late',due,20);
 SELECT report INTO STRICT sample FROM public.assistant_owner_support_days WHERE club_id=b AND business_day=due;
 IF public.assistant_queue_counts(sample) IS DISTINCT FROM q THEN RAISE EXCEPTION 'late cost changed snapshot'; END IF;
END $$;
SELECT 'PASS 52 accepted events, 12 intake IDs across two clubs and exact six-source digest, daily replay';
