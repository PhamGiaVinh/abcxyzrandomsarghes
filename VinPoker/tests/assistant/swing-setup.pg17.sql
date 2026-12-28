\set ON_ERROR_STOP on
DO $$ BEGIN
 IF current_database()<>'vp_ai_00' OR current_user<>'vp_fixture'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR current_setting('server_version_num')::int / 10000 <> 17
 OR EXISTS(SELECT FROM pg_extension WHERE extname='pg_net')
 THEN RAISE EXCEPTION 'local only'; END IF;
END $$;
\i tests/dealerSwingAuthorization/disposableDb.fixture.sql
\i supabase/migrations/20270128000001_dealer_swing_authorization_containment_v1.sql
CREATE TABLE auth.users(id uuid PRIMARY KEY);
ALTER TABLE public.clubs ADD COLUMN status text DEFAULT 'approved', ADD COLUMN owner_id uuid;
CREATE TABLE public.dealer_schedule_runs(id uuid PRIMARY KEY,club_id uuid,work_date date,status text,published_at timestamptz);
CREATE TABLE public.dealer_shift_assignments(id uuid PRIMARY KEY,club_id uuid,run_id uuid,dealer_id uuid,
 work_date date,scheduled_start_at timestamptz,scheduled_end_at timestamptz,status text);
\i supabase/pending-migrations/20270129000011_assistant_identity.sql
\i supabase/pending-migrations/20270129000062_assistant_staff_shifts.sql
\i supabase/pending-migrations/20270129000063_assistant_shift_proposals.sql
\i supabase/pending-migrations/20270129000064_assistant_shift_reviews.sql
\i supabase/pending-migrations/20270129000065_assistant_shift_publication.sql
\i supabase/pending-migrations/20270129000066_assistant_shift_receipt.sql
\i supabase/pending-migrations/20270129000067_assistant_schedule_writer_lock.sql

-- Persist a manual draft across the contention and retry sessions.
INSERT INTO public.dealer_schedule_runs VALUES(
 'a6700000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',current_date,'draft',NULL);
INSERT INTO public.dealer_shift_assignments
 SELECT 'a6700000-0000-4000-8000-000000000002',club_id,'a6700000-0000-4000-8000-000000000001',id,
 current_date,now(),now()+interval '1 hour','draft'
 FROM public.dealers WHERE club_id='10000000-0000-4000-8000-000000000001' ORDER BY id LIMIT 1;
