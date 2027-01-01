-- Disposable campaign database only. Use the same proposal and publication
-- functions as the shift concurrency suite, with a synthetic downstream writer.
\i tests/assistant/shift-tables.pg17.sql
\i tests/assistant/shift-review-setup.pg17.sql
\i tests/assistant/shift-publish-setup.pg17.sql
\i supabase/pending-migrations/20270129000119_assistant_shift_activity.sql
\i supabase/pending-migrations/20270129000118_assistant_assignment_history.sql
\i supabase/pending-migrations/20270129000073_assistant_work_measurement.sql
\i supabase/pending-migrations/20270129000015_assistant_feedback.sql
\i supabase/pending-migrations/20270129000074_assistant_verified_cases.sql
\i supabase/pending-migrations/20270129000117_assistant_link_case_costs.sql
\i supabase/migrations/20270115000003_cashier_tour_money_v1.sql
\i supabase/pending-migrations/20270129000021_assistant_registration_quotes.sql
\i supabase/pending-migrations/20270129000024_assistant_registration_digest.sql
\i supabase/pending-migrations/20270129000101_assistant_tour_sources.sql
\i supabase/pending-migrations/20270129000025_assistant_journey.sql
\i supabase/pending-migrations/20270129000028_assistant_booking_digest.sql
-- Synthetic F&B timestamps. Quote schema and reporting functions from source.
CREATE TABLE public.fnb_orders(id uuid PRIMARY KEY,club_id uuid,client_request_id text,
 paid_at timestamptz, shipped_at timestamptz, cancelled_at timestamptz);
\i supabase/pending-migrations/20270129000031_assistant_fnb_quotes.sql
\i supabase/pending-migrations/20270129000033_assistant_food_digest.sql
-- Expand the synthetic order ledger with the native cashier receipt fields.
ALTER TABLE public.fnb_orders ADD COLUMN subtotal_vnd bigint, ADD COLUMN is_comp boolean DEFAULT false,
 ADD COLUMN status text, ADD COLUMN paid_by uuid, ADD COLUMN cancelled_by uuid, ADD COLUMN payment_method text DEFAULT 'cash';
CREATE TABLE public.fnb_order_events(id uuid DEFAULT gen_random_uuid(),order_id uuid,club_id uuid,
 action text,old_status text,new_status text,actor uuid);
\i supabase/pending-migrations/20270129000097_assistant_food_sales.sql
\i supabase/pending-migrations/20270129000089_assistant_owner_reach_delivery.sql
\i supabase/pending-migrations/20270129000095_assistant_owner_effort.sql
\i tests/assistant/paid-seat-setup.pg17.sql
