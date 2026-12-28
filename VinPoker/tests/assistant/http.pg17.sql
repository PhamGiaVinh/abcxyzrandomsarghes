\i tests/assistant/knowledge.pg17.sql
\i supabase/migrations/20270129000003_assistant_reply_outbox.sql
UPDATE public.tournaments SET status='scheduled' WHERE id='93000000-0000-4000-8000-000000000001';
INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,status) VALUES
('93000000-0000-4000-8000-000000000002','92000000-0000-4000-8000-000000000002','Test','2099-01-01 16:00Z',100,'scheduled');
SET ROLE authenticated;
SELECT public.assistant_publish_faq('92000000-0000-4000-8000-000000000002','start','vi',0,
 'schedule',ARRAY['Start?'],'16:00 UTC',now()+interval '1 day',
 '93000000-0000-4000-8000-000000000002','2099-01-01 16:00Z');
RESET ROLE;
GRANT SELECT(id,club_id,start_time,status,deleted_at) ON public.tournaments TO service_role;

INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,status) VALUES
('93000000-0000-4000-8000-000000000003','92000000-0000-4000-8000-000000000001','Flight B','2099-01-01 13:00Z',200,'scheduled');
SET ROLE authenticated;
SELECT public.assistant_publish_faq('92000000-0000-4000-8000-000000000001','price-a','vi',0,
 'schedule',ARRAY['Price?'],'100 TEST',now()+interval '1 day',
 '93000000-0000-4000-8000-000000000001','2099-01-01 12:00Z');
SELECT public.assistant_publish_faq('92000000-0000-4000-8000-000000000001','price-b','vi',0,
 'schedule',ARRAY['Price?'],'200 TEST',now()+interval '1 day',
 '93000000-0000-4000-8000-000000000003','2099-01-01 13:00Z');
RESET ROLE;
\i supabase/migrations/20270129000004_assistant_reply_context.sql
\i supabase/migrations/20270129000005_assistant_clarifications.sql
\i supabase/migrations/20270129000006_assistant_pending_question.sql

-- Validate context boundaries before HTTP, rolling back all test messages.
BEGIN;
SET LOCAL ROLE service_role;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 refs jsonb:='[{"id":"price-a","version":1},{"id":"price-b","version":1}]';
 job jsonb;
BEGIN
 IF has_function_privilege('authenticated','public.assistant_pending_question(uuid,bigint,bigint,bigint,bigint)','EXECUTE')
 OR has_function_privilege('anon','public.assistant_options_reply(uuid,text,bigint,text,text,jsonb)','EXECUTE')
 THEN RAISE EXCEPTION 'context privileges'; END IF;
 PERFORM public.assistant_options_reply(a,'220:9',77,'vi','event',refs);
 job:=public.assistant_claim_reply(a,220);
 IF public.assistant_pending_question(a,220,77,24,NULL) IS NOT NULL THEN RAISE EXCEPTION 'unconfirmed'; END IF;
 PERFORM public.assistant_finish_reply(a,'220:9',(job->>'attempt')::uuid,23);
 IF jsonb_array_length(public.assistant_pending_question(a,220,77,24,23)->'options') IS DISTINCT FROM 2
 OR public.assistant_pending_question(a,221,77,24,NULL) IS NOT NULL
 OR public.assistant_pending_question(b,220,77,24,NULL) IS NOT NULL
 OR public.assistant_pending_question(a,220,78,24,NULL) IS NOT NULL
 OR public.assistant_pending_question(a,220,77,24,22) IS NOT NULL
 OR public.assistant_pending_question(a,220,77,23,NULL) IS NOT NULL
 THEN RAISE EXCEPTION 'wrong scope or sequence'; END IF;
END $$;
RESET ROLE;
SAVEPOINT original_question;
UPDATE public.tournaments SET status='cancelled' WHERE name='Flight B';
DO $$ BEGIN
 IF public.assistant_pending_question('92000000-0000-4000-8000-000000000001',220,77,24,NULL) IS NOT NULL
 THEN RAISE EXCEPTION 'cancelled option'; END IF;
END $$;
ROLLBACK TO original_question;
UPDATE public.assistant_replies SET finished_at=now()-interval '31 minutes' WHERE event_key='220:9';
DO $$ BEGIN
 IF public.assistant_pending_question('92000000-0000-4000-8000-000000000001',220,77,24,NULL) IS NOT NULL
 THEN RAISE EXCEPTION 'expired question'; END IF;
END $$;
ROLLBACK TO original_question;
SELECT public.assistant_queue_reply('92000000-0000-4000-8000-000000000001','220:10',77,'vi','[]',true);
DO $$ BEGIN
 IF public.assistant_pending_question('92000000-0000-4000-8000-000000000001',220,77,24,NULL) IS NOT NULL
 THEN RAISE EXCEPTION 'prior question resurrected'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS pending scope, receipt, cancellation, expiry and supersession';
