-- Isolated function-level test, not release validation of migrations 115/233.
BEGIN;
CREATE OR REPLACE FUNCTION public.is_tournament_registration_closed(uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('test.closed',true),'false')::boolean $$;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 player uuid:='91000000-0000-4000-8000-000000000002';
 slot uuid:=gen_random_uuid(); jid uuid; combined jsonb; tour uuid; entry uuid:=gen_random_uuid(); q jsonb; receipt jsonb;
 sent bigint:=floor(extract(epoch FROM statement_timestamp()));
BEGIN
 SELECT id INTO STRICT tour FROM public.tournaments WHERE club_id=a;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES(a,player,111,81,statement_timestamp()-interval '1 minute');
 UPDATE public.tournaments SET free_rake_slots=5 WHERE id=tour;
 INSERT INTO public.assistant_inventory(id,club_id,resource,kind,label,starts_at,capacity,price)
 VALUES(slot,a,gen_random_uuid(),'room','Twin',now()+interval '1 day',1,500);
 INSERT INTO public.tournament_entries(id,tournament_id,player_id,entry_no,source,status)
 VALUES(entry,tour,player,1,'online','seated');
 SET LOCAL ROLE service_role;
 PERFORM set_config('request.jwt.claim.role','service_role',true);
 IF public.assistant_reentry_quote(a,111,81,tour,1,sent) IS NOT NULL THEN RAISE EXCEPTION 'T206 active player'; END IF;
 RESET ROLE;
 UPDATE public.tournament_entries SET status='busted' WHERE id=entry;
 SET LOCAL ROLE service_role;
 q:=public.assistant_reentry_quote(a,111,81,tour,2,sent);
 IF q->>'total' IS DISTINCT FROM '1100000' OR public.assistant_reentry_options(a,111,81,sent)->0->>'id' IS DISTINCT FROM tour::text
 OR public.assistant_register_confirm(a,111,81,(q->>'id')::uuid) IS NOT NULL THEN RAISE EXCEPTION 'T207 wrong quote'; END IF;
 PERFORM set_config('test.closed','true',true);
 IF public.assistant_reentry_confirm(a,111,81,(q->>'id')::uuid) IS NOT NULL THEN RAISE EXCEPTION 'T208 closed'; END IF;
 PERFORM set_config('test.closed','false',true);
 RESET ROLE;
 INSERT INTO public.tournament_entries(id,tournament_id,player_id,entry_no,source,status)
 VALUES(gen_random_uuid(),tour,player,2,'online','busted');
 SET LOCAL ROLE service_role;
 IF public.assistant_reentry_confirm(a,111,81,(q->>'id')::uuid) IS NOT NULL THEN RAISE EXCEPTION 'T209 source changed'; END IF;
 q:=public.assistant_reentry_quote(a,111,81,tour,3,sent);
 jid:=(public.assistant_journey_quote(a,111,81,10,sent,ARRAY[slot])->>'id')::uuid;
 IF public.assistant_bundle_select(a,111,81,sent,'reentry') IS NOT NULL THEN RAISE EXCEPTION 'T210 ambiguous selection'; END IF;
 IF public.assistant_bundle_preview(a,111,81,jid,(q->>'id')::uuid,NULL) IS NULL THEN RAISE EXCEPTION 'T211 preview'; END IF;
 IF public.assistant_reentry_confirm(a,111,81,(q->>'id')::uuid) IS DISTINCT FROM jsonb_build_object('status','BUNDLED','id',jid)
 THEN RAISE EXCEPTION 'T212 standalone reentry after grouping'; END IF;
 combined:=public.assistant_bundle_confirm(a,111,81,jid);
 IF combined->>'status' IS DISTINCT FROM 'CONFIRMED' OR combined IS DISTINCT FROM public.assistant_bundle_confirm(a,111,81,jid)
 THEN RAISE EXCEPTION 'T213 reentry bundle replay'; END IF;
 receipt:=combined->'registration';
 IF receipt->>'total' IS DISTINCT FROM '1100000' OR receipt->>'reference' NOT LIKE 'REENTRY-%'
 OR receipt IS DISTINCT FROM public.assistant_reentry_confirm(a,111,81,(q->>'id')::uuid)
 OR public.assistant_reentry_quote(a,111,81,tour,4,sent) IS NOT NULL THEN RAISE EXCEPTION 'T214 reentry'; END IF;
 RESET ROLE;
 IF (SELECT reserved FROM public.assistant_inventory WHERE id=slot) IS DISTINCT FROM 1 OR (SELECT free_rake_used FROM public.tournaments WHERE id=tour)<>1 OR
 (SELECT count(*) FROM public.tournament_registrations WHERE player_id=player AND source_entry_id IS NOT NULL)<>1
 THEN RAISE EXCEPTION 'T215 conservation'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS reentry eligibility, closure, source change, full price and replay';
\i tests/assistant/reentry-bundle.pg17.sql
