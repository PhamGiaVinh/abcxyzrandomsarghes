ALTER TABLE public.dealers ADD COLUMN full_name text DEFAULT 'Test Dealer';
CREATE TABLE public.dealer_shift_templates(id uuid PRIMARY KEY, club_id uuid,label text,active boolean,
 scheduled_start_at timestamptz,scheduled_end_at timestamptz);
CREATE FUNCTION public.is_club_admin(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.is_club_dealer_control(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$
 SELECT $1='91000000-0000-4000-8000-000000000003' AND $2='92000000-0000-4000-8000-000000000001'
$$;
\i supabase/pending-migrations/20270129000063_assistant_shift_proposals.sql
\i supabase/pending-migrations/20270129000064_assistant_shift_reviews.sql
