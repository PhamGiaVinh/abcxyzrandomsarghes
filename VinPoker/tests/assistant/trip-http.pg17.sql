\i supabase/pending-migrations/20270129000027_assistant_journey_options.sql
\i supabase/pending-migrations/20270129000022_assistant_registration_options.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
BEGIN
 PERFORM public.assistant_journey_cancel(a,111,81,id) FROM public.assistant_journeys WHERE request_id=99;
 INSERT INTO public.tournaments(id,club_id,name,status,live_status,start_time,buy_in,rake_amount,
 service_fee_amount,free_rake_enabled,free_rake_slots,free_rake_used)
 VALUES(gen_random_uuid(),a,'Main TEST','registering','registering',((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date+1+time '16:30') AT TIME ZONE 'Asia/Ho_Chi_Minh',1000000,100000,0,false,0,0);
 INSERT INTO public.assistant_inventory(club_id,resource,kind,label,starts_at,capacity,price)
 SELECT club_id,resource,kind,label,starts_at+interval '24 hours',1,500 FROM public.assistant_inventory WHERE kind='room';
 INSERT INTO public.assistant_inventory(club_id,resource,kind,label,starts_at,capacity,price)
 VALUES(a,gen_random_uuid(),'ride','Airport TEST',now()+interval '23 hours',1,80);
END $$;

ALTER TABLE public.club_settings ADD COLUMN timezone text;
\i supabase/pending-migrations/20270129000001_assistant_public_knowledge.sql
\i supabase/pending-migrations/20270129000002_assistant_faq_visibility.sql
\i supabase/pending-migrations/20270129000003_assistant_reply_outbox.sql
\i supabase/pending-migrations/20270129000004_assistant_reply_context.sql
\i supabase/pending-migrations/20270129000005_assistant_clarifications.sql
\i supabase/pending-migrations/20270129000006_assistant_pending_question.sql
\i supabase/pending-migrations/20270129000007_assistant_club_calendar.sql
\i supabase/pending-migrations/20270129000136_assistant_request_intake.sql
\i supabase/pending-migrations/20270129000008_assistant_support_consent.sql
\i supabase/pending-migrations/20270129000009_assistant_support_handoff.sql
\i supabase/pending-migrations/20270129000075_assistant_feedback_invitation.sql
\i supabase/pending-migrations/20270129000115_assistant_ops_calendar.sql
INSERT INTO public.club_settings(club_id,timezone) VALUES ('92000000-0000-4000-8000-000000000001','Asia/Ho_Chi_Minh')
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
SELECT set_config('request.jwt.claim.sub',owner_id::text,false) FROM public.clubs WHERE id='92000000-0000-4000-8000-000000000001';
SET ROLE authenticated;
SELECT public.assistant_publish_faq(club_id,'main-trip','vi',0,'schedule',ARRAY['Main TEST?'],
 'Main TEST · {{club_start}}',now()+interval '2 days',id,start_time)
 FROM public.tournaments WHERE name='Main TEST';
RESET ROLE;
GRANT SELECT(id,club_id,start_time,status,deleted_at) ON public.tournaments TO service_role;
