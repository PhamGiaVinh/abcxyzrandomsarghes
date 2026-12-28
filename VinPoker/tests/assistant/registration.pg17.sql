\i supabase/pending-migrations/20270129000021_assistant_registration_quotes.sql
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 player uuid:='91000000-0000-4000-8000-000000000002';
 tour uuid; binding uuid; q jsonb; receipt jsonb; sent bigint:=floor(extract(epoch FROM statement_timestamp()));
BEGIN
 SELECT id INTO STRICT tour FROM public.tournaments WHERE club_id=a;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES(a,player,111,81,statement_timestamp()-interval '1 minute') RETURNING id INTO binding;
 IF has_function_privilege('authenticated','public.assistant_register_confirm(uuid,bigint,bigint,uuid)','EXECUTE') THEN RAISE EXCEPTION 'T196 browser write'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_register_quote(b,111,81,tour,1,sent) IS NOT NULL THEN RAISE EXCEPTION 'T197 wrong club'; END IF;
 q:=public.assistant_register_quote(a,111,81,tour,1,sent);
 IF q->>'total' IS DISTINCT FROM '1100000' OR q IS DISTINCT FROM public.assistant_register_quote(a,111,81,tour,1,sent)
 THEN RAISE EXCEPTION 'T198 quote'; END IF;
 IF public.assistant_register_confirm(a,111,82,(q->>'id')::uuid) IS NOT NULL THEN RAISE EXCEPTION 'T199 wrong peer'; END IF;
 RESET ROLE;
 IF EXISTS(SELECT FROM public.tournament_registrations WHERE player_id=player) THEN RAISE EXCEPTION 'T200 early write'; END IF;
 UPDATE public.tournaments SET service_fee_amount=50000 WHERE id=tour;
 SET LOCAL ROLE service_role;
 IF public.assistant_register_confirm(a,111,81,(q->>'id')::uuid) IS NOT NULL THEN RAISE EXCEPTION 'T201 price drift'; END IF;
 q:=public.assistant_register_quote(a,111,81,tour,2,sent);
 RESET ROLE;
 UPDATE public.assistant_registration_quotes SET expires_at=now()-interval '1 second' WHERE id=(q->>'id')::uuid;
 SET LOCAL ROLE service_role;
 IF public.assistant_register_confirm(a,111,81,(q->>'id')::uuid) IS NOT NULL THEN RAISE EXCEPTION 'T202 expired'; END IF;
 q:=public.assistant_register_quote(a,111,81,tour,3,sent);
 receipt:=public.assistant_register_confirm(a,111,81,(q->>'id')::uuid);
 IF receipt->>'total' IS DISTINCT FROM '1150000' OR receipt->>'reference' NOT LIKE 'VINREG%'
 OR receipt IS DISTINCT FROM public.assistant_register_confirm(a,111,81,(q->>'id')::uuid)
 OR public.assistant_register_quote(a,111,81,tour,4,sent) IS NOT NULL THEN RAISE EXCEPTION 'T203 idempotency'; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM public.tournament_registrations WHERE player_id=player AND status='pending')<>1
 OR (SELECT free_rake_used FROM public.tournaments WHERE id=tour)<>1 THEN RAISE EXCEPTION 'T204 conservation'; END IF;
 UPDATE public.assistant_links SET revoked_at=clock_timestamp() WHERE id=binding;
 IF public.assistant_register_confirm(a,111,81,(q->>'id')::uuid) IS NOT NULL THEN RAISE EXCEPTION 'T205 revoked retry'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS preview, price drift, expiry, scoped confirmation, retry and revocation';
