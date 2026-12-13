-- Candidate for isolated verification only. Do not alter historical hand snapshots.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';

CREATE FUNCTION spectator_projection_v2.entry_portrait_v1(tour uuid, entry_key uuid, player uuid, attempt integer)
RETURNS text LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT p.avatar_url FROM public.tournament_entries e
 JOIN public.tournaments t ON t.id=e.tournament_id
 LEFT JOIN public.club_members m ON m.club_id=t.club_id AND m.id=e.member_id
 JOIN public.profiles p ON p.user_id=CASE WHEN e.member_id IS NULL THEN e.player_id ELSE m.player_user_id END
 WHERE e.id=entry_key AND e.tournament_id=tour AND e.player_id=player AND e.entry_no=attempt
   AND p.avatar_url LIKE 'https://%'
$$;
REVOKE ALL ON FUNCTION spectator_projection_v2.entry_portrait_v1(uuid,uuid,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;

-- Link/unlink and public photo changes invalidate both projections, in the writer transaction.
CREATE FUNCTION spectator_projection_v2.portrait_dirty_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE tour uuid; member_key uuid; account uuid;
BEGIN
 IF TG_TABLE_NAME='club_members' THEN member_key:=NEW.id;
 ELSIF TG_TABLE_NAME='profiles' THEN account:=CASE WHEN TG_OP='DELETE' THEN OLD.user_id ELSE NEW.user_id END;
 END IF;
 FOR tour IN
   SELECT DISTINCT e.tournament_id FROM public.tournament_entries e
   JOIN public.tournaments t ON t.id=e.tournament_id
   LEFT JOIN public.club_members m ON m.club_id=t.club_id AND m.id=e.member_id
   JOIN public.tournament_seats s ON s.tournament_id=e.tournament_id AND s.entry_id=e.id
     AND s.player_id=e.player_id AND s.entry_number=e.entry_no AND s.is_active
   WHERE (m.id=member_key OR account=CASE WHEN e.member_id IS NULL THEN e.player_id ELSE m.player_user_id END)
   ORDER BY 1
 LOOP
   PERFORM spectator_projection_v2.mark_dirty(tour,'tables','generation','component');
   PERFORM spectator_projection_v2.mark_dirty(tour,'ranking','generation','component');
 END LOOP;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION spectator_projection_v2.portrait_dirty_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER tracker_profile_portrait_dirty AFTER INSERT OR UPDATE OF avatar_url OR DELETE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION spectator_projection_v2.portrait_dirty_v1();
CREATE TRIGGER tracker_member_portrait_dirty AFTER UPDATE OF player_user_id ON public.club_members
FOR EACH ROW WHEN (OLD.player_user_id IS DISTINCT FROM NEW.player_user_id)
EXECUTE FUNCTION spectator_projection_v2.portrait_dirty_v1();
CREATE TRIGGER tracker_entry_portrait_tables AFTER UPDATE OF member_id ON public.tournament_entries
FOR EACH ROW WHEN (OLD.member_id IS DISTINCT FROM NEW.member_id)
EXECUTE FUNCTION spectator_projection_v2.mark_row_dirty('tables');
CREATE TRIGGER tracker_entry_portrait_ranking AFTER UPDATE OF member_id ON public.tournament_entries
FOR EACH ROW WHEN (OLD.member_id IS DISTINCT FROM NEW.member_id)
EXECUTE FUNCTION spectator_projection_v2.mark_row_dirty('ranking');

CREATE TABLE spectator_projection_v2.portrait_rollback_v1(original text NOT NULL, installed text NOT NULL);
REVOKE ALL ON spectator_projection_v2.portrait_rollback_v1 FROM PUBLIC,anon,authenticated,service_role;
DO $migration$
DECLARE target constant regprocedure:='public.get_public_spectator_projection_source_v2(uuid,text,uuid)'::regprocedure;
 original text:=replace(pg_get_functiondef(target),chr(13),''); changed text;
 h_key text:=$x$'avatarUrl', hp.avatar_url,$x$;
 r_key text:=$x$'avatarUrl', s.avatar_url,$x$;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=target AND prosecdef AND provolatile='s' AND proowner='postgres'::regrole)
 OR has_function_privilege('anon',target,'EXECUTE') OR has_function_privilege('authenticated',target,'EXECUTE')
 OR cardinality(string_to_array(original,h_key))<>2 OR cardinality(string_to_array(original,r_key))<>2
 OR position('h.display_state' in original)=0 THEN RAISE EXCEPTION 'portrait_source_drift'; END IF;
 changed:=replace(original,h_key,$x$'avatarUrl', CASE WHEN h.display_state='live' THEN COALESCE(
   (SELECT nullif(seat.avatar_url,'') FROM public.tournament_seats seat WHERE seat.entry_id=e.id AND seat.is_active
      AND seat.tournament_id=p_tournament_id AND seat.player_id=hp.player_id AND seat.entry_number=hp.entry_number
      AND seat.seat_number=hp.seat_number ORDER BY seat.created_at DESC LIMIT 1),
   spectator_projection_v2.entry_portrait_v1(p_tournament_id,e.id,hp.player_id,hp.entry_number))
   ELSE hp.avatar_url END,$x$);
 changed:=replace(changed,r_key,$x$'avatarUrl', COALESCE(nullif(s.avatar_url,''),
   spectator_projection_v2.entry_portrait_v1(p_tournament_id,e.id,c.player_id,c.entry_number)),$x$);
 EXECUTE changed;
 INSERT INTO spectator_projection_v2.portrait_rollback_v1 VALUES(original,replace(pg_get_functiondef(target),chr(13),''));
END $migration$;
COMMIT;
