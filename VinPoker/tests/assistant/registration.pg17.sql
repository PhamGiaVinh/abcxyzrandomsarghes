\i supabase/pending-migrations/20270129000021_assistant_registration_quotes.sql
BEGIN;
\i tests/assistant/support-checks.pg17.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 player uuid:='91000000-0000-4000-8000-000000000002';
 tour uuid; binding uuid; q jsonb; receipt jsonb; sent bigint:=floor(extract(epoch FROM statement_timestamp()));
BEGIN
 SELECT id INTO STRICT tour FROM public.tournaments WHERE club_id=a;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES(a,player,111,81,statement_timestamp()-interval '1 minute') RETURNING id INTO binding;
 PERFORM pg_temp.support_check(196,'browser execute privilege',to_jsonb(has_function_privilege('authenticated','public.assistant_register_confirm(uuid,bigint,bigint,uuid)','EXECUTE')),'false');
 SET LOCAL ROLE service_role;
 PERFORM pg_temp.support_check(197,'foreign club quoted',to_jsonb(public.assistant_register_quote(b,111,81,tour,1,sent) IS NOT NULL),'false');
 q:=public.assistant_register_quote(a,111,81,tour,1,sent);
 IF q->>'total' IS DISTINCT FROM '1100000' OR q IS DISTINCT FROM public.assistant_register_quote(a,111,81,tour,1,sent)
 THEN RAISE EXCEPTION 'T198 quote'; END IF;
 PERFORM pg_temp.support_check(198,'replayed quote VND',jsonb_build_object('total',q->'total'),'{"total":"1100000"}');
 PERFORM pg_temp.support_check(199,'wrong peer confirmed',to_jsonb(public.assistant_register_confirm(a,111,82,(q->>'id')::uuid) IS NOT NULL),'false');
 RESET ROLE;
 PERFORM pg_temp.support_check(200,'registrations before consent',to_jsonb((SELECT count(*) FROM public.tournament_registrations WHERE player_id=player)),'0');
 UPDATE public.tournaments SET service_fee_amount=50000 WHERE id=tour;
 SET LOCAL ROLE service_role;
 PERFORM pg_temp.support_check(201,'changed price confirmed',to_jsonb(public.assistant_register_confirm(a,111,81,(q->>'id')::uuid) IS NOT NULL),'false');
 q:=public.assistant_register_quote(a,111,81,tour,2,sent);
 RESET ROLE;
 UPDATE public.assistant_registration_quotes SET expires_at=now()-interval '1 second' WHERE id=(q->>'id')::uuid;
 SET LOCAL ROLE service_role;
 PERFORM pg_temp.support_check(202,'expired quote confirmed',to_jsonb(public.assistant_register_confirm(a,111,81,(q->>'id')::uuid) IS NOT NULL),'false');
 q:=public.assistant_register_quote(a,111,81,tour,3,sent);
 receipt:=public.assistant_register_confirm(a,111,81,(q->>'id')::uuid);
 IF receipt->>'total' IS DISTINCT FROM '1150000' OR coalesce(receipt->>'reference','') !~ '^VINREG[A-Z0-9]{8}$'
 OR receipt IS DISTINCT FROM public.assistant_register_confirm(a,111,81,(q->>'id')::uuid)
 OR public.assistant_register_quote(a,111,81,tour,4,sent) IS NOT NULL THEN RAISE EXCEPTION 'T203 idempotency'; END IF;
 PERFORM pg_temp.support_check(203,'replayed receipt VND',jsonb_build_object('total',receipt->'total'),'{"total":"1150000"}');
 RESET ROLE;
 PERFORM pg_temp.support_check(204,'confirmation conservation',
   jsonb_build_object('pending',(SELECT count(*) FROM public.tournament_registrations WHERE player_id=player AND status='pending'),
     'rakeUsed',(SELECT free_rake_used FROM public.tournaments WHERE id=tour)), '{"pending":1,"rakeUsed":1}');
 UPDATE public.assistant_links SET revoked_at=clock_timestamp() WHERE id=binding;
 PERFORM pg_temp.support_check(205,'revoked retry confirmed',to_jsonb(public.assistant_register_confirm(a,111,81,(q->>'id')::uuid) IS NOT NULL),'false');
END $$;
SELECT 'SUPPORT_CHECKS='||current_setting('fixture.support_checks');
ROLLBACK;
SELECT 'PASS preview, price drift, expiry, scoped confirmation, retry and revocation';
