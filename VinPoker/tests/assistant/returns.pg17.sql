\i tests/assistant/owner.pg17.sql
\i supabase/pending-migrations/20270129000011_assistant_identity.sql
ALTER TABLE IF EXISTS public.tournament_entries RENAME TO fixture_entries;
ALTER TABLE IF EXISTS public.tournament_registrations RENAME TO fixture_registrations;
CREATE TABLE public.tournament_entries(id uuid DEFAULT gen_random_uuid(),tournament_id uuid,player_id uuid,checked_in_at timestamptz);
CREATE TABLE public.tournament_registrations(id uuid,club_id uuid,player_id uuid);
CREATE TABLE public.assistant_fnb_quotes(id uuid,binding uuid,registration_id uuid,order_id uuid,confirmed_at timestamptz);
CREATE TABLE public.fnb_orders(id uuid,club_id uuid,client_request_id text,paid_at timestamptz,shipped_at timestamptz,cancelled_at timestamptz);
\i supabase/pending-migrations/20270129000093_assistant_returns.sql
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 d date:='2024-06-01'; lo timestamptz:='2024-05-31 23:00Z';
 p uuid:='91000000-0000-4000-8000-000000000001';
 q uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); link_id uuid; r jsonb;
BEGIN
 INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,status) VALUES(a,a,'TEST A',lo,100,'finished'),(b,b,'TEST B',lo,100,'finished');
 INSERT INTO public.tournament_entries(tournament_id,player_id,checked_in_at)
 VALUES(a,p,lo-interval '7 days'),(a,p,lo-interval '6 days 1 second'),(b,p,lo-interval '2 days'),
 (a,a,lo-interval '30 days'),(a,a,lo+interval '1 day'),(a,b,lo-interval '90 days'),(a,b,lo),
 (a,q,lo-interval '6 days'),(a,q,lo);
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at) VALUES(a,p,4123,5123,lo-interval '9 days') RETURNING id INTO link_id;
 INSERT INTO public.tournament_registrations VALUES(q,a,p);
 INSERT INTO public.assistant_fnb_quotes VALUES(q,link_id,q,o,lo);
 INSERT INTO public.fnb_orders VALUES(o,a,'assistant:'||q::text,lo,lo+interval '1 hour',NULL);
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',p::text,true);
 r:=public.assistant_owner_support(a,d)->'returns';
 IF jsonb_array_length(r->'7') IS DISTINCT FROM 1 OR r#>>'{7,0,repeat}' IS DISTINCT FROM 'food:'||o::text
 OR jsonb_array_length(r->'30') IS DISTINCT FROM 1 OR r#>'{30,0,repeat}' IS DISTINCT FROM 'null'::jsonb
 OR jsonb_array_length(r->'90') IS DISTINCT FROM 1 OR (r#>>'{90,0,repeat}' LIKE 'entry:%') IS NOT TRUE
 THEN RAISE EXCEPTION 'return cohort mismatch %',r; END IF;
 IF public.assistant_owner_support(a,d-2)->'returns' IS DISTINCT FROM '{"7":[],"30":[],"90":[]}'::jsonb
 THEN RAISE EXCEPTION 'empty cohort'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS owner return cohorts 7/30/90';
