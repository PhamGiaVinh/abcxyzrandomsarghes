-- Disposable campaign database only. Use the same proposal and publication
-- functions as the shift concurrency suite, with a synthetic downstream writer.
\i tests/assistant/shift-tables.pg17.sql
\i tests/assistant/shift-review-setup.pg17.sql
\i tests/assistant/shift-publish-setup.pg17.sql
\i supabase/migrations/20270129000119_assistant_shift_activity.sql
\i supabase/migrations/20270129000118_assistant_assignment_history.sql
\i supabase/migrations/20270129000073_assistant_work_measurement.sql
\i supabase/migrations/20270129000015_assistant_feedback.sql
\i supabase/migrations/20270129000074_assistant_verified_cases.sql
\i supabase/migrations/20270129000117_assistant_link_case_costs.sql
\i supabase/migrations/20270129000025_assistant_journey.sql
\i supabase/migrations/20270129000028_assistant_booking_digest.sql
\i supabase/migrations/20270129000089_assistant_owner_reach_delivery.sql
\i supabase/migrations/20270129000095_assistant_owner_effort.sql
