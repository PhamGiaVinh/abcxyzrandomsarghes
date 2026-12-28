-- Isolated function-level test, not release validation of migrations 115/233.
\i supabase/migrations/20270129000023_assistant_reentry.sql
BEGIN;
CREATE OR REPLACE FUNCTION public.is_tournament_registration_closed(uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('test.closed',true),'false')::boolean $$;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 player uuid:='91000000-0000-4000-8000-000000000002';
 tour uuid; entry uuid:=gen_random_uuid(); q jsonb; receipt jsonb;
 sent bigint:=floor(extract(epoch FROM statement_timestamp()));
BEGIN
 SELECT id INTO STRICT tour FROM public.tournaments WHERE club_id=a;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES(a,player,111,81,statement_timestamp()-interval '1 minute');
 UPDATE public.tournaments SET free_rake_slots=5 WHERE id=tour;
 INSERT INTO public.tournament_entries(id,tournament_id,player_id,entry_no,source,status)
 VALUES(entry,tour,player,1,'online','seated');
 SET LOCAL ROLE service_role;
 PERFORM set_config('request.jwt.claim.role','service_role',true);
 IF public.assistant_reentry_quote(a,111,81,tour,1,sent) IS NOT NULL THEN RAISE EXCEPTION 'active player'; END IF;
 RESET ROLE;
 UPDATE public.tournament_entries SET status='busted' WHERE id=entry;
 SET LOCAL ROLE service_role;
 q:=public.assistant_reentry_quote(a,111,81,tour,2,sent);
 IF q->>'total' IS DISTINCT FROM '1100000' OR public.assistant_reentry_options(a,111,81,sent)->0->>'id' IS DISTINCT FROM tour::text
 OR public.assistant_register_confirm(a,111,81,(q->>'id')::uuid) IS NOT NULL THEN RAISE EXCEPTION 'wrong quote'; END IF;
 PERFORM set_config('test.closed','true',true);
 IF public.assistant_reentry_confirm(a,111,81,(q->>'id')::uuid) IS NOT NULL THEN RAISE EXCEPTION 'closed'; END IF;
 PERFORM set_config('test.closed','false',true);
 RESET ROLE;
 INSERT INTO public.tournament_entries(id,tournament_id,player_id,entry_no,source,status)
 VALUES(gen_random_uuid(),tour,player,2,'online','busted');
 SET LOCAL ROLE service_role;
 IF public.assistant_reentry_confirm(a,111,81,(q->>'id')::uuid) IS NOT NULL THEN RAISE EXCEPTION 'source changed'; END IF;
 q:=public.assistant_reentry_quote(a,111,81,tour,3,sent);
 receipt:=public.assistant_reentry_confirm(a,111,81,(q->>'id')::uuid);
 IF receipt->>'total' IS DISTINCT FROM '1100000' OR receipt->>'reference' NOT LIKE 'REENTRY-%'
 OR receipt IS DISTINCT FROM public.assistant_reentry_confirm(a,111,81,(q->>'id')::uuid)
 OR public.assistant_reentry_quote(a,111,81,tour,4,sent) IS NOT NULL THEN RAISE EXCEPTION 'reentry'; END IF;
 RESET ROLE;
 IF (SELECT free_rake_used FROM public.tournaments WHERE id=tour)<>1 OR
 (SELECT count(*) FROM public.tournament_registrations WHERE player_id=player AND source_entry_id IS NOT NULL)<>1
 THEN RAISE EXCEPTION 'conservation'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS reentry eligibility, closure, source change, full price and replay';
