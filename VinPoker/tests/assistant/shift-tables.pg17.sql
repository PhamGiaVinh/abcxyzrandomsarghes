CREATE TABLE public.dealers(id uuid PRIMARY KEY,club_id uuid,user_id uuid,status text,deleted_at timestamptz);
CREATE TABLE public.dealer_schedule_runs(id uuid PRIMARY KEY,club_id uuid,work_date date,status text,published_at timestamptz);
CREATE TABLE public.dealer_shift_assignments(id uuid PRIMARY KEY,club_id uuid,run_id uuid,dealer_id uuid,
 work_date date,scheduled_start_at timestamptz,scheduled_end_at timestamptz,status text);
\i supabase/pending-migrations/20270129000062_assistant_staff_shifts.sql
