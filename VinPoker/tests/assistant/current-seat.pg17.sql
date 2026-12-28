\set ON_ERROR_STOP on
DO $$ BEGIN
  IF current_database() <> 'vp_ai_00' OR current_user <> 'vp_fixture'
    OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
    OR inet_server_port() <> 56483
  THEN RAISE EXCEPTION 'local fixture only'; END IF;
END $$;

-- Extend the disposable Cashier schema with the session keys required by Floor.
CREATE ROLE postgres NOLOGIN;
CREATE TABLE public.table_sessions (
  id uuid PRIMARY KEY, game_table_id uuid REFERENCES public.game_tables,
  tournament_id uuid REFERENCES public.tournaments, club_id uuid REFERENCES public.clubs,
  closed_at timestamptz
);
ALTER TABLE public.tournament_tables ADD COLUMN game_table_id uuid REFERENCES public.game_tables,
  ADD COLUMN table_session_id uuid REFERENCES public.table_sessions;
ALTER TABLE public.tournament_seats ADD COLUMN tournament_table_id uuid REFERENCES public.tournament_tables,
  ADD COLUMN table_session_id uuid REFERENCES public.table_sessions, ADD COLUMN created_at timestamptz DEFAULT now();
ALTER TABLE public.seat_assignment_history ADD COLUMN created_at timestamptz DEFAULT now();
GRANT USAGE ON SCHEMA auth, floor_private TO postgres;
GRANT SELECT ON public.tournaments, public.tournament_tables, public.game_tables,
  public.table_sessions, public.tournament_entries, public.tournament_seats,
  public.seat_draw_receipts, public.seat_assignment_history TO postgres;
\i supabase/migrations/20270128000044_floor_seat_ticket_read_v1.sql

BEGIN;
DO $$
DECLARE
  tour uuid; club uuid; player uuid; owner_actor uuid; other_actor uuid;
  physical uuid := gen_random_uuid(); logical uuid := gen_random_uuid();
  session_id uuid := gen_random_uuid(); entry uuid := gen_random_uuid();
  seat uuid := gen_random_uuid(); result jsonb;
BEGIN
  SELECT t.id,c.id,r.player_id,c.owner_id INTO STRICT tour,club,player,owner_actor
    FROM public.tournaments t JOIN public.clubs c ON c.id=t.club_id
    JOIN public.tournament_registrations r ON r.tournament_id=t.id
    WHERE c.name='AI TEST A';
  SELECT owner_id INTO STRICT other_actor FROM public.clubs WHERE name='AI TEST B';
  INSERT INTO public.game_tables(id,club_id,table_number) VALUES(physical,club,7);
  INSERT INTO public.table_sessions VALUES(session_id,physical,tour,club,NULL);
  INSERT INTO public.tournament_tables(id,tournament_id,table_id,game_table_id,table_session_id,table_number)
    VALUES(logical,tour,physical,physical,session_id,7);
  INSERT INTO public.tournament_entries(id,tournament_id,player_id,entry_no,source,status,seat_id,seat_number)
    VALUES(entry,tour,player,1,'online','seated',seat,4);
  INSERT INTO public.tournament_seats(id,tournament_id,player_id,entry_id,table_id,seat_number,tournament_table_id,table_session_id)
    VALUES(seat,tour,player,entry,physical,4,logical,session_id);
  INSERT INTO public.seat_draw_receipts(tournament_id,entry_id,player_id,display_name,table_id,table_number,
    seat_id,seat_number,receipt_code,qr_payload,draw_type)
    VALUES(tour,entry,player,'TEST',physical,7,seat,4,'TEST-SEAT','{}','manual');
  PERFORM set_config('request.jwt.claim.sub',owner_actor::text,true);
  SET LOCAL ROLE authenticated;
  result := public.get_current_floor_seat_ticket_v1(tour,entry,seat);
  IF result->>'error' IS DISTINCT FROM 'ticket_proof_missing' THEN RAISE EXCEPTION 'missing proof %',result; END IF;
  RESET ROLE;
  INSERT INTO public.seat_assignment_history(tournament_id,entry_id,player_id,to_table_id,to_table_number,
    to_seat_number,reason,draw_type,actor_user_id,metadata)
    VALUES(tour,entry,player,physical,7,4,'move','manual',owner_actor,
      jsonb_build_object('to_tournament_table_id',logical,'destination_session_id',session_id,
        'chip_count_at_move',30000,'receipt_code','TEST-SEAT'));
  SET LOCAL ROLE authenticated;
  result := public.get_current_floor_seat_ticket_v1(tour,entry,seat);
  IF NOT coalesce(result @> jsonb_build_object('ok',true,'table_number',7,'seat_number',4,
    'table_session_id',session_id,'seat_id',seat,'entry_id',entry),false)
  THEN RAISE EXCEPTION 'seat tuple mismatch %',result; END IF;
  PERFORM set_config('request.jwt.claim.sub',other_actor::text,true);
  result := public.get_current_floor_seat_ticket_v1(tour,entry,seat);
  IF result->>'error' IS DISTINCT FROM 'actor_not_allowed' THEN RAISE EXCEPTION 'other club accepted'; END IF;
  PERFORM set_config('request.jwt.claim.sub',player::text,true);
  result := public.get_current_floor_seat_ticket_v1(tour,entry,seat);
  IF result->>'error' IS DISTINCT FROM 'actor_not_allowed' THEN RAISE EXCEPTION 'player used Floor authority'; END IF;
  PERFORM set_config('request.jwt.claim.sub',owner_actor::text,true);
  RESET ROLE;
  UPDATE public.tournament_entries SET seat_id=gen_random_uuid() WHERE id=entry;
  result := public.get_current_floor_seat_ticket_v1(tour,entry,seat);
  IF result->>'error' IS DISTINCT FROM 'ticket_not_current' THEN RAISE EXCEPTION 'old seat accepted'; END IF;
  UPDATE public.tournament_entries SET seat_id=seat WHERE id=entry;
  UPDATE public.table_sessions SET closed_at=now() WHERE id=session_id;
  result := public.get_current_floor_seat_ticket_v1(tour,entry,seat);
  IF result->>'error' IS DISTINCT FROM 'ticket_not_current' THEN RAISE EXCEPTION 'closed session accepted'; END IF;
END $$;
ROLLBACK;
SELECT 'Verified Floor reader: current tuple, missing proof, wrong club, player, relocated entry and closed session';
