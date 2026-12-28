\i tests/assistant/knowledge.pg17.sql
\i supabase/migrations/20270129000003_assistant_reply_outbox.sql
\i supabase/migrations/20270129000004_assistant_reply_context.sql
\i supabase/migrations/20270129000005_assistant_clarifications.sql
\i supabase/migrations/20270129000006_assistant_pending_question.sql
\i supabase/migrations/20270129000007_assistant_club_calendar.sql
SET ROLE authenticated;
SELECT public.assistant_publish_faq('92000000-0000-4000-8000-000000000001','hours','vi',2,
 'policy',ARRAY['Hours?'],'16:00',now()+interval '1 day');
SET ROLE service_role;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 src jsonb:='[{"id":"hours","version":3}]';
 job jsonb;
BEGIN
 IF has_table_privilege('authenticated','public.assistant_replies','SELECT') OR
 has_function_privilege('authenticated','public.assistant_claim_reply(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'grants'; END IF;
 PERFORM public.assistant_queue_reply(a,'117:1',77,'vi',src,false);
 PERFORM public.assistant_queue_reply(a,'117:1',77,'vi',src,false);
 BEGIN
 PERFORM public.assistant_queue_reply(b,'117:1',77,'vi',src,false);
 RAISE EXCEPTION 'scope changed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF public.assistant_claim_reply(b,117) IS NOT NULL OR public.assistant_claim_reply(a,118) IS NOT NULL
 THEN RAISE EXCEPTION 'foreign worker'; END IF;
 job:=public.assistant_claim_reply(a,117);
 IF job->'answers' IS DISTINCT FROM '["16:00"]'::jsonb OR job->>'key' IS DISTINCT FROM '117:1'
 OR public.assistant_claim_reply(a,117) IS NOT NULL THEN RAISE EXCEPTION 'claim'; END IF;
 PERFORM public.assistant_finish_reply(a,'117:1',(job->>'attempt')::uuid,123);
 PERFORM public.assistant_queue_reply(a,'117:2',77,'vi',src,false);
 PERFORM public.assistant_queue_reply(a,'117:3',77,'vi','[]',true);
END $$;
SET ROLE authenticated;
SELECT public.assistant_publish_faq('92000000-0000-4000-8000-000000000001','hours','vi',3,'withdraw',NULL,NULL,NULL);
SET ROLE service_role;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; job jsonb;
BEGIN
 job:=public.assistant_claim_reply(a,117);
 IF job->>'state' IS DISTINCT FROM 'suppressed' OR job ? 'chatId' THEN RAISE EXCEPTION 'withdrawn'; END IF;
 job:=public.assistant_claim_reply(a,117);
 IF job->>'key' IS DISTINCT FROM '117:3' THEN RAISE EXCEPTION 'handoff'; END IF;
 PERFORM public.assistant_finish_reply(a,'117:3',(job->>'attempt')::uuid,NULL);
 IF public.assistant_claim_reply(a,117) IS NOT NULL THEN RAISE EXCEPTION 'duplicate'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT array_agg(state ORDER BY event_key) FROM public.assistant_replies)
 IS DISTINCT FROM ARRAY['accepted','suppressed','unknown'] THEN RAISE EXCEPTION 'delivery'; END IF;
END $$;
SELECT 'PASS grants, replay, scope, approval, withdrawal and unknown outcome';

SET ROLE service_role;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; job jsonb;
BEGIN
 IF has_function_privilege('authenticated','public.assistant_clarify_reply(uuid,text,bigint,text,text)','EXECUTE')
 THEN RAISE EXCEPTION 'client may enqueue'; END IF;
 BEGIN
   PERFORM public.assistant_clarify_reply(a,'117:5',77,'vi','arbitrary text');
   RAISE EXCEPTION 'unexpected template';
 EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM public.assistant_clarify_reply(a,'117:5',77,'vi','flight');
 PERFORM public.assistant_clarify_reply(a,'117:5',77,'vi','event');
 PERFORM public.assistant_queue_reply(a,'117:5',77,'vi','[]',true);
 job:=public.assistant_claim_reply(a,117);
 IF job->>'clarification' IS DISTINCT FROM 'flight' OR job->>'needsStaff' IS DISTINCT FROM 'false'
 OR job->'answers' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'changed intent'; END IF;
 PERFORM public.assistant_finish_reply(a,'117:5',(job->>'attempt')::uuid,321);
 IF public.assistant_claim_reply(a,117) IS NOT NULL THEN RAISE EXCEPTION 'duplicate'; END IF;
END $$;
RESET ROLE;
SELECT 'PASS clarification role, template, conflicting replay and attribution';
