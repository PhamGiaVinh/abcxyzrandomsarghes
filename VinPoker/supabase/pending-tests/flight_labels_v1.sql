-- Integrated local PG17 fixture with the 4831/4846 functions and two test clubs.
\set ON_ERROR_STOP on
BEGIN;
DO $test$
DECLARE
  club uuid; owner_id_test uuid; other_owner uuid; player uuid;
  ev uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
  d uuid:=gen_random_uuid(); first_b uuid:=gen_random_uuid(); out_b uuid:=gen_random_uuid();
  detail jsonb; labels jsonb;
BEGIN
  IF current_database() NOT LIKE 'vinpoker_ops_%'
     OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
     OR to_regnamespace('net') IS NOT NULL THEN RAISE EXCEPTION 'isolated fixture required'; END IF;
  SELECT id,owner_id INTO STRICT club,owner_id_test FROM public.clubs WHERE name='Test A';
  SELECT owner_id INTO STRICT other_owner FROM public.clubs WHERE name='Test B' AND owner_id<>owner_id_test;
  SELECT id INTO STRICT player FROM auth.users WHERE id NOT IN (owner_id_test,other_owner) ORDER BY id LIMIT 1;
  INSERT INTO public.tournament_events(id,club_id,name) VALUES(ev,club,'Labels test');
  INSERT INTO public.tournaments(id,club_id,event_id,name,phase,flight_label,live_status) VALUES
    (b,club,ev,'Main Event','flight','B','registering'),
    (c,club,ev,'Main Event','flight','C','registering'),
    (d,club,ev,'Main Event · Flight D','flight','D','registering');
  INSERT INTO public.tournament_registrations(id,club_id,tournament_id,player_id,buy_in,total_pay,reference_code,status)
    VALUES(first_b,club,b,player,1000000,1000000,'TEST-'||first_b,'confirmed');
  INSERT INTO public.tournament_entries(id,registration_id,tournament_id,player_id,entry_no,status)
    VALUES(out_b,first_b,b,player,1,'busted');
  INSERT INTO public.tournament_registrations(club_id,tournament_id,player_id,buy_in,total_pay,reference_code,status,source_entry_id) VALUES
    (club,b,player,1000000,1000000,'REENTRY-'||b,'confirmed',out_b),
    (club,c,player,1000000,1000000,'TEST-'||c,'confirmed',NULL);
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',owner_id_test::text,true);
  detail:=public.get_flight_entry_detail_v1(club,b,ev,NULL,'all',NULL,NULL);
  SELECT jsonb_object_agg(f->>'id',f->>'name') INTO labels FROM jsonb_array_elements(detail->'flights') f;
  IF labels IS DISTINCT FROM jsonb_build_object(b,'Main Event · Flight B',c,'Main Event · Flight C',d,'Main Event · Flight D')
    THEN RAISE EXCEPTION 'wrong flight labels'; END IF;
  IF detail#>'{summary,event}' IS DISTINCT FROM '{"buys":3,"firstEntries":2,"reentries":1,"uniquePlayers":1}'::jsonb
    OR public.get_flight_entry_detail_v1(club,b,ev,b,'again',NULL,NULL)#>>'{rows,0,code}' IS DISTINCT FROM 'REENTRY-'||b
    OR public.get_flight_entry_detail_v1(club,b,ev,c,'again',NULL,NULL)->>'count' IS DISTINCT FROM '0'
    THEN RAISE EXCEPTION 'unexpected entry totals or receipts'; END IF;
  PERFORM set_config('request.jwt.claim.sub',other_owner::text,true);
  BEGIN
    PERFORM public.get_flight_entry_detail_v1(club,b,ev,NULL,'all',NULL,NULL);
    RAISE EXCEPTION 'wrong club';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $test$;
ROLLBACK;
