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
