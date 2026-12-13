-- Owner-gated. Preserve all existing writers and their ACLs.
BEGIN;
SET LOCAL lock_timeout='3s';
CREATE FUNCTION floor_private.variance_history_allowed(a uuid,hid uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $gate$
DECLARE c record; n integer;
BEGIN
 IF a IS NULL THEN RETURN false; END IF;
 SELECT t.club_id,tt.game_table_id,h.* INTO c
 FROM public.tournaments t JOIN public.tournament_tables tt ON tt.tournament_id=t.id
 JOIN public.table_sessions s ON s.id=tt.table_session_id AND s.game_table_id=tt.game_table_id AND s.tournament_id=t.id
 JOIN public.tournament_hands h ON h.tournament_id=t.id AND h.tournament_table_id=tt.id AND h.table_session_id=s.id
 WHERE h.id=hid AND h.status='completed' AND h.is_voided=false AND h.hand_number IS NOT NULL
   AND s.closed_at IS NULL AND s.control_mode='tracker' AND tt.status='active'
   AND t.status::text IN ('live','registration_closed','registration_open','running','in_progress','paused','break')
 FOR UPDATE OF t,tt,s,h;
 IF NOT FOUND THEN RETURN false; END IF;
 IF public.is_club_floor(a,c.club_id) IS NOT TRUE THEN
   PERFORM da.id FROM public.dealers d JOIN public.dealer_assignments da ON da.dealer_id=d.id
   JOIN public.dealer_attendance att ON att.id=da.attendance_id
   WHERE d.club_id=c.club_id AND d.user_id=a AND d.status='active' AND da.table_id=c.game_table_id
     AND da.table_session_id=c.table_session_id AND da.status='assigned' AND da.released_at IS NULL
     AND att.status IN ('checked_in','overtime') AND att.check_out_time IS NULL FOR SHARE OF d,da,att;
   GET DIAGNOSTICS n=ROW_COUNT;
   IF n<>1 OR public.is_club_tracker(a,c.club_id) IS NOT TRUE THEN RETURN false; END IF;
 END IF;
 IF EXISTS(SELECT FROM public.tournament_payout_runs WHERE tournament_id=c.tournament_id)
   OR EXISTS(SELECT FROM floor_private.variance_recounts WHERE intent->>1=c.tournament_table_id::text
      AND recorded_at>=c.created_at)
   OR EXISTS(SELECT FROM public.tournament_hands h WHERE h.tournament_id=c.tournament_id AND NOT coalesce(h.is_voided,false)
    AND (h.status='in_progress' OR h.hand_number IS NULL OR (h.hand_number>=c.hand_number AND
       (h.tournament_table_id IS DISTINCT FROM c.tournament_table_id OR h.table_session_id IS DISTINCT FROM c.table_session_id
        OR h.status IS DISTINCT FROM 'completed' OR h.is_voided IS NULL OR (h.hand_number=c.hand_number AND h.id<>hid)))))
 THEN RETURN false; END IF;
 -- Do not propagate across an entry change or a move to another table.
 IF EXISTS(SELECT FROM public.hand_players p JOIN public.tournament_hands h ON h.id=p.hand_id
   WHERE h.tournament_id=c.tournament_id AND h.hand_number>=c.hand_number AND NOT h.is_voided AND (
      p.entry_number IS NULL OR EXISTS(SELECT FROM public.tournament_entries e WHERE e.tournament_id=c.tournament_id
       AND e.player_id=p.player_id AND e.entry_no>p.entry_number)
      OR EXISTS(SELECT FROM public.tournament_seats st WHERE st.tournament_id=c.tournament_id
       AND st.player_id=p.player_id AND st.is_active AND (st.table_session_id IS DISTINCT FROM c.table_session_id
       OR st.tournament_table_id IS DISTINCT FROM c.tournament_table_id OR st.entry_number IS DISTINCT FROM p.entry_number))))
 THEN RETURN false; END IF;
 RETURN true;
END $gate$;
REVOKE ALL ON FUNCTION floor_private.variance_history_allowed(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.variance_history_access(p_tournament uuid,p_hand uuid) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path='' SET lock_timeout='3s' AS $access$
 SELECT EXISTS(SELECT FROM public.tournament_hands h WHERE h.id=p_hand AND h.tournament_id=p_tournament
   AND floor_private.variance_history_allowed(auth.uid(),h.id))
$access$;
REVOKE ALL ON FUNCTION public.variance_history_access(uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.variance_history_access(uuid,uuid) TO authenticated;
-- Reuse the reviewed atomic writer, audit wrapper and recovery path under distinct names.
-- Abort on missing guards or a changed call site. Never patch the legacy functions.
DO $clone$
DECLARE src text; dest text; body text; anchor text; replacement text; i int;
BEGIN
 FOR i IN 1..3 LOOP
  src:=(ARRAY['public.commit_tournament_settlement_outcome(uuid,uuid,bigint,text,bigint,text,text,text,jsonb,jsonb,jsonb,jsonb)',
              'public.commit_tracker_hand_correction_outcome(uuid,uuid,bigint,text,bigint,text,text,text,jsonb,jsonb,jsonb,jsonb,text)',
              'public.resolve_tracker_correction_intent_v1(uuid,uuid,uuid,text,bigint,text,text,text)'])[i];
  dest:=(ARRAY['floor_private.variance_history_core','public.variance_history_commit','public.variance_history_resolve'])[i];
  SELECT replace(pg_get_functiondef(oid),chr(13),'') INTO STRICT body FROM pg_proc
    WHERE oid=src::regprocedure AND prosecdef AND proowner='postgres'::regrole;
  IF position('service_role_only' IN body)=0 OR position('CREATE OR REPLACE FUNCTION '||split_part(src,'(',1)||'(' IN body)<>1
   THEN RAISE EXCEPTION 'history_catalog_drift'; END IF;
  body:=replace(body,'CREATE OR REPLACE FUNCTION '||split_part(src,'(',1)||'(','CREATE FUNCTION '||dest||'(');
  IF i=1 THEN
    IF position('tracker_blind_correction_requires_frozen_posts' IN body)=0 OR position('stale_entry_stack' IN body)=0
      OR position('stale_source_revision' IN body)=0 THEN RAISE EXCEPTION 'history_writer_drift';END IF;
    anchor:=$old$IF NOT (public.is_club_owner(p_actor_user_id, v_tournament.club_id)
    OR public.is_club_admin(p_actor_user_id, v_tournament.club_id)) THEN$old$;
    replacement:='IF floor_private.variance_history_allowed(p_actor_user_id,p_hand_id) IS NOT TRUE THEN';
  ELSIF i=2 THEN
    body:=overlay(body placing ', p_epoch bigint' from position(')' IN body) for 0);
    anchor:='public.commit_tournament_settlement_outcome(';
    replacement:='floor_private.variance_history_core(';
    IF position(E'\nBEGIN\n' IN body)=0 THEN RAISE EXCEPTION 'history_wrapper_drift'; END IF;
    body:=replace(body,E'\nBEGIN\n',E'\nBEGIN\n IF floor_private.variance_history_allowed(p_actor_user_id,p_hand_id) IS NOT TRUE OR NOT EXISTS (SELECT FROM public.tournament_hands h JOIN public.table_sessions s ON s.id=h.table_session_id WHERE h.id=p_hand_id AND s.control_epoch=p_epoch) THEN RAISE EXCEPTION ''actor_not_authorized''; END IF;\n');
  ELSE
    anchor:='(public.is_club_owner(p_actor_user_id,club) OR public.is_club_admin(p_actor_user_id,club))';
    replacement:='floor_private.variance_history_allowed(p_actor_user_id,p_hand_id)';
  END IF;
  IF array_length(string_to_array(body,anchor),1)<>2 THEN RAISE EXCEPTION 'history_contract_drift %',src; END IF;
  EXECUTE replace(body,anchor,replacement);
 END LOOP;
END $clone$;
REVOKE ALL ON FUNCTION floor_private.variance_history_core(uuid,uuid,bigint,text,bigint,text,text,text,jsonb,jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.variance_history_commit(uuid,uuid,bigint,text,bigint,text,text,text,jsonb,jsonb,jsonb,jsonb,text,bigint),public.variance_history_resolve(uuid,uuid,uuid,text,bigint,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.variance_history_commit(uuid,uuid,bigint,text,bigint,text,text,text,jsonb,jsonb,jsonb,jsonb,text,bigint),public.variance_history_resolve(uuid,uuid,uuid,text,bigint,text,text,text) TO service_role;
COMMIT;
