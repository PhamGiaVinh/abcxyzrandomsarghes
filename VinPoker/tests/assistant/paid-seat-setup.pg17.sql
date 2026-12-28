CREATE TABLE public.table_sessions (
  id uuid PRIMARY KEY, game_table_id uuid REFERENCES public.game_tables,
  tournament_id uuid REFERENCES public.tournaments, club_id uuid REFERENCES public.clubs,
  closed_at timestamptz
);
ALTER TABLE public.tournament_tables ADD COLUMN game_table_id uuid REFERENCES public.game_tables,
  ADD COLUMN table_session_id uuid REFERENCES public.table_sessions;
ALTER TABLE public.tournament_seats ADD COLUMN tournament_table_id uuid REFERENCES public.tournament_tables,
  ADD COLUMN table_session_id uuid REFERENCES public.table_sessions, ADD COLUMN created_at timestamptz DEFAULT now();
ALTER TABLE public.seat_assignment_history ADD COLUMN created_at timestamptz DEFAULT now();
\i supabase/pending-migrations/20270129000019_assistant_registration_status.sql
\i supabase/pending-migrations/20270129000103_assistant_collection_evidence.sql
\i supabase/pending-migrations/20270129000104_cashier_registration_evidence.sql
\i supabase/pending-migrations/20270129000105_assistant_paid_seats.sql
\i supabase/pending-migrations/20270129000112_assistant_busted_seat_digest.sql
