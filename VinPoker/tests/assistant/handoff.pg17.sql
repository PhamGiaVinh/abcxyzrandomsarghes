\i tests/assistant/dispatch.pg17.sql
\i supabase/pending-migrations/20270129000009_assistant_support_handoff.sql
\i supabase/pending-migrations/20270129000010_assistant_staff_replies.sql
INSERT INTO auth.users(id) VALUES ('91000000-0000-4000-8000-000000000002');
INSERT INTO public.club_cashiers(club_id,user_id) VALUES
 ('92000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000002');
SET ROLE service_role;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; job jsonb;
BEGIN
 PERFORM public.assistant_queue_reply(a,'411:1',81,'vi','[]',true);
 job:=public.assistant_claim_reply(a,411);
 PERFORM public.assistant_finish_reply(a,'411:1',(job->>'attempt')::uuid,10);
 PERFORM public.assistant_support_decision(a,'411:2',81,11,10,'vi',true);
 job:=public.assistant_claim_reply(a,411);
END $$;
RESET ROLE;
SELECT id AS ticket FROM public.assistant_support_cases WHERE decision_key='411:2' \gset
SELECT set_config('test.ticket',:'ticket',false);
SET ROLE authenticated;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 agent uuid:='91000000-0000-4000-8000-000000000002';
 t uuid:=current_setting('test.ticket')::uuid;
BEGIN
 IF has_table_privilege('authenticated','public.assistant_case_events','SELECT') THEN RAISE EXCEPTION 'raw ledger exposed'; END IF;
 BEGIN
 PERFORM public.assistant_case_action(a,t,'take');
 RAISE EXCEPTION 'in-flight AI'; EXCEPTION WHEN lock_not_available THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 BEGIN
 PERFORM public.assistant_inbox(a);
 RAISE EXCEPTION 'cashier without grant'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 PERFORM public.assistant_set_agent(a,agent,true);
 BEGIN
 PERFORM public.assistant_case_action(b,t,'take');
 RAISE EXCEPTION 'foreign case'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT public.assistant_finish_reply(club_id,event_key,attempt,12) FROM public.assistant_replies WHERE event_key='411:2';
SET ROLE service_role;
SELECT public.assistant_queue_reply('92000000-0000-4000-8000-000000000001','411:3',81,'vi','[]',true);
SET ROLE authenticated;
SET request.jwt.claim.sub='91000000-0000-4000-8000-000000000002';
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 t uuid:=current_setting('test.ticket')::uuid;
BEGIN
 IF public.assistant_inbox(a)->0->>'locale' IS DISTINCT FROM 'vi'
 OR public.assistant_inbox(a)->0 ? 'chat_id' THEN RAISE EXCEPTION 'summary'; END IF;
 PERFORM public.assistant_case_action(a,t,'take');
 PERFORM public.assistant_case_action(a,t,'take');
 BEGIN
 PERFORM public.assistant_inbox('92000000-0000-4000-8000-000000000002');
 RAISE EXCEPTION 'other club'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET ROLE service_role;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
BEGIN
 IF public.assistant_claim_reply(a,411)->>'state' IS DISTINCT FROM 'suppressed' THEN RAISE EXCEPTION 'AI replied'; END IF;
 IF NOT public.assistant_route_inbound(a,'411:4',81,'Test inbound') OR
 NOT public.assistant_route_inbound(a,'411:4',81,'Replay') THEN RAISE EXCEPTION 'route'; END IF;
 IF public.assistant_route_inbound(a,'411:5',82,'Other chat') THEN RAISE EXCEPTION 'foreign chat'; END IF;
END $$;
SET ROLE authenticated;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 agent uuid:='91000000-0000-4000-8000-000000000002';
 t uuid:=current_setting('test.ticket')::uuid;
BEGIN
 IF public.assistant_case_messages(a,t)->0->>'text' IS DISTINCT FROM 'Test inbound'
 OR jsonb_array_length(public.assistant_case_messages(a,t))<>1 THEN RAISE EXCEPTION 'duplicate inbound'; END IF;
 PERFORM public.assistant_staff_send(a,t,'a0000000-0000-4000-8000-000000000001','Reply one');
 PERFORM public.assistant_staff_send(a,t,'a0000000-0000-4000-8000-000000000001','Reply one');
 BEGIN
 PERFORM public.assistant_staff_send(a,t,'a0000000-0000-4000-8000-000000000001','Changed');
 RAISE EXCEPTION 'changed replay'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
 PERFORM public.assistant_staff_send(a,t,gen_random_uuid(),'   ');
 RAISE EXCEPTION 'empty'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;

 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 BEGIN
 PERFORM public.assistant_case_action(a,t,'take');
 RAISE EXCEPTION 'double take'; EXCEPTION WHEN lock_not_available THEN NULL; END;
 BEGIN
 PERFORM public.assistant_staff_send(a,t,gen_random_uuid(),'Not assignee');
 RAISE EXCEPTION 'owner override'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM public.assistant_set_agent(a,agent,false);
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 BEGIN
 PERFORM public.assistant_case_messages(a,t);
 RAISE EXCEPTION 'revoked'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 BEGIN
 PERFORM public.assistant_staff_send(a,t,gen_random_uuid(),'No takeover');
 RAISE EXCEPTION 'wrong assignee'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
-- Revoke access but keep the assignment. Dispatch must independently check it.
BEGIN;
SET LOCAL ROLE service_role;
DO $$ BEGIN
 IF public.assistant_claim_staff_reply('92000000-0000-4000-8000-000000000001',411)->>'state'
 IS DISTINCT FROM 'suppressed' THEN RAISE EXCEPTION 'revoked delivery'; END IF;
END $$;
ROLLBACK;
-- Restore the queued state via rollback, then exercise the transfer guard alone.
SET ROLE authenticated;
SET request.jwt.claim.sub='91000000-0000-4000-8000-000000000001';
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; t uuid:=current_setting('test.ticket')::uuid;
BEGIN
 PERFORM public.assistant_case_action(a,t,'return');
 PERFORM public.assistant_case_action(a,t,'take');
 PERFORM public.assistant_staff_send(a,t,'a0000000-0000-4000-8000-000000000002','Reply two');
END $$;
SET ROLE service_role;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; job jsonb;
BEGIN
 IF public.assistant_claim_staff_reply(a,999) IS NOT NULL THEN RAISE EXCEPTION 'foreign bot'; END IF;
 IF public.assistant_claim_staff_reply('92000000-0000-4000-8000-000000000002',411) IS NOT NULL
 THEN RAISE EXCEPTION 'foreign tenant delivery'; END IF;
 job:=public.assistant_claim_staff_reply(a,411);
 IF job->>'text' IS DISTINCT FROM 'Reply two' OR job->>'chatId' IS DISTINCT FROM '81'
 OR public.assistant_claim_staff_reply(a,411) IS NOT NULL THEN RAISE EXCEPTION 'wrong delivery'; END IF;
 BEGIN
   PERFORM public.assistant_finish_staff_reply(a,(job->>'key')::uuid,gen_random_uuid(),11);
   RAISE EXCEPTION 'wrong receipt accepted';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'attempt mismatch' THEN RAISE; END IF;
 END;
 PERFORM set_config('test.attempt',job->>'attempt',false);
END $$;
SET ROLE authenticated;
SET request.jwt.claim.sub='91000000-0000-4000-8000-000000000001';
DO $$ BEGIN
 PERFORM public.assistant_case_action('92000000-0000-4000-8000-000000000001',current_setting('test.ticket')::uuid,'close');
 RAISE EXCEPTION 'closed while sending'; EXCEPTION WHEN lock_not_available THEN NULL;
END $$;
SET ROLE service_role;
SELECT public.assistant_finish_staff_reply('92000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000002',current_setting('test.attempt')::uuid,NULL);
RESET ROLE;
DO $$ BEGIN
 IF (SELECT array_agg(state ORDER BY request_id) FROM public.assistant_staff_outbox)
 IS DISTINCT FROM ARRAY['suppressed','unknown'] THEN RAISE EXCEPTION 'staff outcomes'; END IF;
END $$;
SET ROLE authenticated;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; t uuid:=current_setting('test.ticket')::uuid;
BEGIN
 IF public.assistant_case_messages(a,t)->2->>'state' IS DISTINCT FROM 'unknown' THEN RAISE EXCEPTION 'missing timeline'; END IF;
 PERFORM public.assistant_case_action(a,t,'close');
END $$;
SET ROLE service_role;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
BEGIN
 IF NOT public.assistant_route_inbound(a,'411:4',81,'Retry after close') THEN RAISE EXCEPTION 'retry routed to AI'; END IF;
 IF public.assistant_route_inbound(a,'411:6',81,'New request') THEN RAISE EXCEPTION 'AI not resumed'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.assistant_case_events WHERE case_id=current_setting('test.ticket')::uuid)<>4
 THEN RAISE EXCEPTION 'event count'; END IF;
END $$;
SELECT 'PASS independent revoke and return, wrong tenant, receipt mismatch and unknown delivery';
SELECT 'PASS scoped inbox, single responder, revocation, message replay, return and close';

-- Leave one additional waiting case for two independent psql sessions.
SET ROLE authenticated;
SET request.jwt.claim.sub='91000000-0000-4000-8000-000000000001';
SELECT public.assistant_set_agent('92000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000002',true);
SET ROLE service_role;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; job jsonb;
BEGIN
 PERFORM public.assistant_queue_reply(a,'422:1',82,'vi','[]',true);
 job:=public.assistant_claim_reply(a,422);
 PERFORM public.assistant_finish_reply(a,'422:1',(job->>'attempt')::uuid,10);
 PERFORM public.assistant_support_decision(a,'422:2',82,11,10,'vi',true);
 job:=public.assistant_claim_reply(a,422);
 PERFORM public.assistant_finish_reply(a,'422:2',(job->>'attempt')::uuid,12);
END $$;
RESET ROLE;
