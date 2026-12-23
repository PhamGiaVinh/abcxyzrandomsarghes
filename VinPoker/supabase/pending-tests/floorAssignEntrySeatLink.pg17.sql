\set ON_ERROR_STOP on
-- Run after the candidate on a disposable PG17 current-schema restore.
BEGIN;
SET LOCAL statement_timeout='10s';
DO $test$
DECLARE
  actor uuid:=gen_random_uuid(); other_actor uuid:=gen_random_uuid();
  club uuid:=gen_random_uuid(); tour uuid:=gen_random_uuid(); entry uuid:=gen_random_uuid();
  physical uuid; target uuid; req uuid:=gen_random_uuid(); opened jsonb; result jsonb;
BEGIN
  IF current_database() NOT LIKE 'vinpoker_ops_%' OR inet_server_addr() IS NOT NULL
     OR current_setting('server_version_num')::int/10000<>17 THEN
    RAISE EXCEPTION 'requires isolated vinpoker_ops_ PG17 over local socket';
  END IF;
  INSERT INTO auth.users(id) VALUES(actor),(other_actor);
  INSERT INTO public.clubs(id,owner_id,name,region) VALUES
    (club,actor,'Seat TEST','TEST'),(gen_random_uuid(),other_actor,'Other TEST','TEST');
  INSERT INTO public.club_floors(club_id,user_id,granted_by) VALUES(club,actor,actor);
  INSERT INTO public.tournaments(id,club_id,name,status,live_status,current_level)
    VALUES(tour,club,'Assignment TEST','live','playing',1);
  INSERT INTO public.tournament_entries(id,tournament_id,player_id,entry_no,current_stack,status,source)
    VALUES(entry,tour,actor,1,20000,'registered','manual');
  SELECT id INTO STRICT physical FROM public.game_tables WHERE club_id=club AND table_number=91;
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  SET LOCAL ROLE authenticated;
  opened:=public.floor_open_tournament_table_v3(tour,physical,'manual',gen_random_uuid());
  target:=(opened->>'tournament_table_id')::uuid;
  IF target IS NULL THEN RAISE EXCEPTION 'open failed'; END IF;
  PERFORM set_config('request.jwt.claim.sub',other_actor::text,true);
  IF public.floor_assign_entry_to_seat_v4(entry,target,1,1,req)->>'error' IS DISTINCT FROM 'actor_not_allowed'
    THEN RAISE EXCEPTION 'cross-club assignment not denied'; END IF;
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  result:=public.floor_assign_entry_to_seat_v4(entry,target,1,1,req);
  IF result->>'ok' IS DISTINCT FROM 'true'
    OR public.floor_assign_entry_to_seat_v4(entry,target,1,1,req) IS DISTINCT FROM result
    OR public.floor_assign_entry_to_seat_v4(entry,target,2,1,req)->>'error' IS DISTINCT FROM 'IDEMPOTENCY_CONFLICT'
    THEN RAISE EXCEPTION 'assignment or replay mismatch'; END IF;
  RESET ROLE;
  IF (SELECT count(*) FROM public.tournament_entries e
      JOIN public.tournament_seats s ON s.entry_id=e.id AND s.id=e.seat_id AND s.is_active
      JOIN public.tournament_chip_counts c ON c.tournament_id=e.tournament_id
        AND c.player_id=e.player_id AND c.entry_number=e.entry_no
      WHERE e.id=entry AND e.status='seated' AND e.table_id=physical AND e.seat_number=1
        AND s.tournament_table_id=target AND s.table_session_id=(opened->>'table_session_id')::uuid
        AND s.id=(result->>'seat_id')::uuid AND s.seat_number=e.seat_number
        AND s.chip_count=20000 AND e.current_stack=s.chip_count AND c.chip_count=s.chip_count)<>1
    THEN RAISE EXCEPTION 'missing entry seat link'; END IF;
END $test$;
ROLLBACK;
