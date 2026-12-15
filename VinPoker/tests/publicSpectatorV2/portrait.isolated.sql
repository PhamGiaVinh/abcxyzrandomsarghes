-- Run only in a new, empty local database as postgres.
\set ON_ERROR_STOP on
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA spectator_projection_v2;
CREATE TABLE public.profiles(user_id uuid PRIMARY KEY,avatar_url text);
CREATE TABLE public.club_members(id uuid PRIMARY KEY,club_id uuid,player_user_id uuid);
CREATE TABLE public.tournaments(id uuid PRIMARY KEY,club_id uuid);
CREATE TABLE public.tournament_entries(id uuid PRIMARY KEY,tournament_id uuid,member_id uuid,player_id uuid,entry_no integer);
CREATE TABLE public.tournament_seats(entry_id uuid,tournament_id uuid,player_id uuid,entry_number integer,seat_number integer,is_active boolean,created_at timestamptz,avatar_url text);
CREATE TABLE public.signals(tour uuid, component text);
CREATE FUNCTION spectator_projection_v2.mark_dirty(uuid,text,text,text) RETURNS void LANGUAGE sql AS 'INSERT INTO public.signals VALUES ($1,$2)';
CREATE FUNCTION spectator_projection_v2.mark_row_dirty() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN INSERT INTO public.signals VALUES(NEW.tournament_id,TG_ARGV[0]); RETURN NULL; END';
CREATE FUNCTION public.get_public_spectator_projection_source_v2(p_tournament_id uuid,p_component text,p_fencing_token uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 RETURN (SELECT jsonb_build_array(
    jsonb_build_object('avatarUrl', hp.avatar_url, 'state',h.display_state),
    jsonb_build_object('avatarUrl', s.avatar_url, 'view','ranking'))
 FROM public.tournament_entries e
 JOIN public.tournament_seats s ON s.entry_id=e.id
 JOIN public.tournament_seats c ON c.entry_id=e.id
 CROSS JOIN LATERAL (SELECT s.player_id,s.entry_number,s.seat_number,'https://frozen'::text AS avatar_url) hp
 CROSS JOIN LATERAL (SELECT p_component AS display_state) h
 WHERE e.tournament_id=p_tournament_id);
END $$;
REVOKE ALL ON FUNCTION public.get_public_spectator_projection_source_v2(uuid,text,uuid) FROM PUBLIC;
\ir ../../supabase/migrations/20270128000352_tracker_live_portrait_v1.sql
DO $$ DECLARE club uuid:=gen_random_uuid(); tour uuid:=gen_random_uuid(); member uuid:=gen_random_uuid();
 player uuid:=gen_random_uuid(); account uuid:=gen_random_uuid(); entry uuid:=gen_random_uuid(); j jsonb;
BEGIN
 INSERT INTO public.tournaments VALUES(tour,club);
 INSERT INTO public.profiles VALUES(account,'https://profile');
 INSERT INTO public.club_members VALUES(member,club,NULL);
 INSERT INTO public.tournament_entries VALUES(entry,tour,member,player,1);
 INSERT INTO public.tournament_seats VALUES(entry,tour,player,1,3,true,now(),NULL);
 UPDATE public.club_members SET player_user_id=account;
 IF (SELECT count(DISTINCT component) FROM public.signals)<>2 THEN RAISE EXCEPTION 'missing signals';END IF;
 j:=public.get_public_spectator_projection_source_v2(tour,'live',NULL);
 IF j#>>'{0,avatarUrl}' IS DISTINCT FROM 'https://profile' OR j#>>'{1,avatarUrl}' IS DISTINCT FROM 'https://profile' THEN RAISE EXCEPTION 'profile fallback'; END IF;
 IF spectator_projection_v2.entry_portrait_v1(tour,entry,player,2) IS NOT NULL THEN RAISE EXCEPTION 'wrong entry'; END IF;
 UPDATE public.tournament_seats SET avatar_url='https://chosen';
 j:=public.get_public_spectator_projection_source_v2(tour,'live',NULL);
 IF j#>>'{0,avatarUrl}' IS DISTINCT FROM 'https://chosen' OR j#>>'{1,avatarUrl}' IS DISTINCT FROM 'https://chosen' THEN RAISE EXCEPTION 'seat override'; END IF;
 j:=public.get_public_spectator_projection_source_v2(tour,'last_completed',NULL);
 IF j#>>'{0,avatarUrl}' IS DISTINCT FROM 'https://frozen' THEN RAISE EXCEPTION 'changed history'; END IF;
 UPDATE public.club_members SET player_user_id=NULL;
 IF spectator_projection_v2.entry_portrait_v1(tour,entry,player,1) IS NOT NULL THEN RAISE EXCEPTION 'unlink'; END IF;
 UPDATE public.club_members SET club_id=gen_random_uuid(),player_user_id=account;
 IF spectator_projection_v2.entry_portrait_v1(tour,entry,player,1) IS NOT NULL THEN RAISE EXCEPTION 'cross club'; END IF;
END $$;
\ir portrait.rollback.sql
