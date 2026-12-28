\i tests/assistant/owner.pg17.sql
\i tests/assistant/schedule.pg17.sql
\i supabase/pending-migrations/20270129000011_assistant_identity.sql
\i supabase/pending-migrations/20270129000018_assistant_owner_delivery.sql
INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES('92000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001',111,81,clock_timestamp());
SET ROLE authenticated;
SET request.jwt.claim.sub='91000000-0000-4000-8000-000000000001';
SELECT public.assistant_daily_schedule('92000000-0000-4000-8000-000000000001',true);
RESET ROLE;
