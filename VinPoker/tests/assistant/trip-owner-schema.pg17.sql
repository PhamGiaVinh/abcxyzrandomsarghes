\i supabase/pending-migrations/20270129000016_assistant_daily_schedule.sql
\i supabase/pending-migrations/20270129000018_assistant_owner_delivery.sql
\i supabase/pending-migrations/20270129000024_assistant_registration_digest.sql
\i supabase/pending-migrations/20270129000028_assistant_booking_digest.sql
-- Add lifecycle timestamps to the disposable guest writer for the Owner capture.
ALTER TABLE public.fnb_orders ADD COLUMN paid_at timestamptz, ADD COLUMN shipped_at timestamptz,
 ADD COLUMN cancelled_at timestamptz;
\i supabase/pending-migrations/20270129000033_assistant_food_digest.sql
\i supabase/pending-migrations/20270129000101_assistant_tour_sources.sql
\i supabase/pending-migrations/20270129000105_assistant_paid_seats.sql
\i supabase/pending-migrations/20270129000112_assistant_busted_seat_digest.sql
\i supabase/pending-migrations/20270130000015_assistant_lookup_receipts.sql
\i supabase/pending-migrations/20270130000083_assistant_journey_recent.sql
