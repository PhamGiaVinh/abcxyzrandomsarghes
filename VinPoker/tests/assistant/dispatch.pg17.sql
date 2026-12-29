\i tests/assistant/knowledge.pg17.sql
\i supabase/pending-migrations/20270129000003_assistant_reply_outbox.sql
\i supabase/pending-migrations/20270129000004_assistant_reply_context.sql
\i supabase/pending-migrations/20270129000005_assistant_clarifications.sql
\i supabase/pending-migrations/20270129000006_assistant_pending_question.sql
\i supabase/pending-migrations/20270129000007_assistant_club_calendar.sql
\i supabase/pending-migrations/20270129000136_assistant_request_intake.sql
\i supabase/pending-migrations/20270129000008_assistant_support_consent.sql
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

BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002'; job jsonb;
BEGIN
 IF has_table_privilege('authenticated','public.assistant_support_cases','SELECT')
 OR has_table_privilege('service_role','public.assistant_support_cases','INSERT')
 OR has_function_privilege('authenticated','public.assistant_support_decision(uuid,text,bigint,bigint,bigint,text,boolean)','EXECUTE')
 THEN RAISE EXCEPTION 'support grants'; END IF;
 FOR n IN 1..10 LOOP
   PERFORM public.assistant_queue_reply(a,'312:'||n,100+n,'vi','[]',true);
   job:=public.assistant_claim_reply(a,312);
   PERFORM public.assistant_finish_reply(a,'312:'||n,(job->>'attempt')::uuid,CASE WHEN n=1 THEN NULL ELSE 20 END);
 END LOOP;
 UPDATE public.assistant_replies SET finished_at=now()-interval '31 minutes' WHERE event_key='312:2';
 PERFORM public.assistant_support_decision(a,'312:11',101,21,NULL,'vi',true);
 PERFORM public.assistant_support_decision(a,'312:12',102,21,NULL,'vi',true);
 PERFORM public.assistant_support_decision(b,'312:13',103,21,NULL,'vi',true);
 PERFORM public.assistant_support_decision(a,'313:14',104,21,NULL,'vi',true);
 PERFORM public.assistant_support_decision(a,'312:15',105,21,19,'vi',true);
 PERFORM public.assistant_support_decision(a,'312:16',106,20,NULL,'vi',true);
 PERFORM public.assistant_support_decision(a,'312:17',107,21,NULL,'en',true);
 PERFORM public.assistant_support_decision(a,'312:18',999,21,NULL,'vi',true);
 IF (SELECT count(*) FROM public.assistant_replies WHERE support_outcome='unbound')<>8
 OR EXISTS (SELECT FROM public.assistant_support_cases) THEN RAISE EXCEPTION 'unbound created case'; END IF;
 PERFORM public.assistant_support_decision(a,'312:19',109,21,20,'vi',false);
 PERFORM public.assistant_support_decision(a,'312:19',109,21,20,'vi',true);
 IF EXISTS (SELECT FROM public.assistant_support_cases) THEN RAISE EXCEPTION 'decline overwritten'; END IF;
 PERFORM public.assistant_support_decision(a,'312:20',110,21,NULL,'vi',true);
 PERFORM public.assistant_support_decision(a,'312:20',110,21,NULL,'vi',true);
 IF (SELECT count(*) FROM public.assistant_support_cases)<>1 OR NOT EXISTS
 (SELECT FROM public.assistant_support_cases WHERE club_id=a AND chat_id=110 AND offer_key='312:10'
 AND decision_key='312:20' AND state='waiting') THEN RAISE EXCEPTION 'invalid support case'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS support role, receipt, expiry, club, bot, parent, order, locale, chat, decline and replay';
