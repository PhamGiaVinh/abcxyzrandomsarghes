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
