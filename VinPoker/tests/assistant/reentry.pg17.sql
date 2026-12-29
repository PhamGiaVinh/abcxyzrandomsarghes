-- Isolated function-level test, not release validation of migrations 115/233.
BEGIN;
\i tests/assistant/support-checks.pg17.sql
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
 PERFORM pg_temp.support_check(206,'active player quoted',to_jsonb(public.assistant_reentry_quote(a,111,81,tour,1,sent) IS NOT NULL),'false');
 RESET ROLE;
 UPDATE public.tournament_entries SET status='busted' WHERE id=entry;
 SET LOCAL ROLE service_role;
 q:=public.assistant_reentry_quote(a,111,81,tour,2,sent);
 IF q->>'total' IS DISTINCT FROM '1100000' OR public.assistant_reentry_options(a,111,81,sent)->0->>'id' IS DISTINCT FROM tour::text
 THEN RAISE EXCEPTION 'T207 wrong quote'; END IF;
 PERFORM pg_temp.support_check(207,'wrong registration path',jsonb_build_object('total',q->'total',
   'accepted',public.assistant_register_confirm(a,111,81,(q->>'id')::uuid) IS NOT NULL),'{"total":"1100000","accepted":false}');
 PERFORM set_config('test.closed','true',true);
 PERFORM pg_temp.support_check(208,'closed registration confirmed',to_jsonb(public.assistant_reentry_confirm(a,111,81,(q->>'id')::uuid) IS NOT NULL),'false');
 PERFORM set_config('test.closed','false',true);
 RESET ROLE;
 INSERT INTO public.tournament_entries(id,tournament_id,player_id,entry_no,source,status)
 VALUES(gen_random_uuid(),tour,player,2,'online','busted');
 SET LOCAL ROLE service_role;
 PERFORM pg_temp.support_check(209,'changed source confirmed',to_jsonb(public.assistant_reentry_confirm(a,111,81,(q->>'id')::uuid) IS NOT NULL),'false');
 q:=public.assistant_reentry_quote(a,111,81,tour,3,sent);
 jid:=(public.assistant_journey_quote(a,111,81,10,sent,ARRAY[slot])->>'id')::uuid;
 PERFORM pg_temp.support_check(210,'ambiguous bundle selected',to_jsonb(public.assistant_bundle_select(a,111,81,sent,'reentry') IS NOT NULL),'false');
 PERFORM pg_temp.support_check(211,'preview matches journey',to_jsonb(public.assistant_bundle_preview(a,111,81,jid,(q->>'id')::uuid,NULL)->>'id'=jid::text),'true');
 PERFORM pg_temp.support_check(212,'standalone reentry blocked',
   to_jsonb(public.assistant_reentry_confirm(a,111,81,(q->>'id')::uuid)=jsonb_build_object('status','BUNDLED','id',jid)),'true');
 combined:=public.assistant_bundle_confirm(a,111,81,jid);
 IF combined->>'status' IS DISTINCT FROM 'CONFIRMED' OR combined IS DISTINCT FROM public.assistant_bundle_confirm(a,111,81,jid)
 THEN RAISE EXCEPTION 'T213 reentry bundle replay'; END IF;
 PERFORM pg_temp.support_check(213,'replayed bundle',jsonb_build_object('status',combined->'status'),'{"status":"CONFIRMED"}');
 receipt:=combined->'registration';
 IF receipt->>'total' IS DISTINCT FROM '1100000' OR coalesce(receipt->>'reference','') !~ '^REENTRY-[A-Z0-9]{8}$'
 OR receipt IS DISTINCT FROM public.assistant_reentry_confirm(a,111,81,(q->>'id')::uuid)
 OR public.assistant_reentry_quote(a,111,81,tour,4,sent) IS NOT NULL THEN RAISE EXCEPTION 'T214 reentry'; END IF;
 RESET ROLE;
 PERFORM pg_temp.support_check(214,'reentry receipt and source',
   (SELECT jsonb_build_object('total',r.total_pay::text,'sourceEntry',e.entry_no,'waiver',r.used_free_rake)
    FROM public.tournament_registrations r
    JOIN public.tournament_entries e ON e.id=r.source_entry_id AND e.tournament_id=tour AND e.player_id=player
    JOIN public.assistant_registration_quotes aq ON aq.registration_id=r.id AND aq.id=(q->>'id')::uuid
    WHERE r.club_id=a AND r.tournament_id=tour AND r.player_id=player AND r.reference_code=receipt->>'reference'),
   '{"total":"1100000","sourceEntry":2,"waiver":false}');
 PERFORM pg_temp.support_check(215,'reentry conservation',jsonb_build_object(
   'reserved',(SELECT reserved FROM public.assistant_inventory WHERE id=slot),
   'rakeUsed',(SELECT free_rake_used FROM public.tournaments WHERE id=tour),
   'reentries',(SELECT count(*) FROM public.tournament_registrations WHERE player_id=player AND source_entry_id IS NOT NULL)),
   '{"reserved":1,"rakeUsed":1,"reentries":1}');
END $$;
SELECT 'SUPPORT_CHECKS='||current_setting('fixture.support_checks');
ROLLBACK;
SELECT 'PASS reentry eligibility, closure, source change, full price and replay';
\i tests/assistant/reentry-bundle.pg17.sql
