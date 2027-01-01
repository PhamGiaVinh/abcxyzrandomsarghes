-- The registration fixture has already checked the disposable database and loopback connection.
CREATE ROLE postgres NOLOGIN;
CREATE SCHEMA floor_private AUTHORIZATION postgres;
ALTER TABLE public.tournaments ADD COLUMN registration_closed_at timestamptz;
GRANT USAGE,CREATE ON SCHEMA public TO postgres;
GRANT USAGE ON SCHEMA auth TO postgres;
GRANT SELECT ON public.clubs,public.club_accountants,public.user_roles,
 public.tournament_registrations,public.cashier_refund_requests,public.tournaments TO postgres;
GRANT TRIGGER,REFERENCES ON public.tournaments TO postgres;
GRANT REFERENCES ON public.clubs TO postgres;
SET ROLE postgres;
\i supabase/migrations/20261029092203_owner_tour_rake_live_read_v1.sql
\i supabase/migrations/20261029092520_tour_revenue_buy_close_snapshot_v1.sql
\i supabase/migrations/20261029100324_tour_revenue_shared_live_source_v1.sql
