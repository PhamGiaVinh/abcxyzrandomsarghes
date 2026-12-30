BEGIN;
SET LOCAL lock_timeout='5s';

-- Requires the exact locked-anchor fence from 20270128000107.
DO $migration$
DECLARE
 original text:=replace(pg_get_functiondef('public.upsert_rotation_plan(uuid,uuid,jsonb,uuid[])'::regprocedure),chr(13),'');
 seam text:=$old$  -- Same outer lock as canonical open/close/perform_swing. Acquire tables in
  -- UUID order; schedule precedes assignment to match lock_rotation_slot.
  PERFORM 1 FROM public.game_tables g WHERE g.id=ANY(v_requested_scope)
    AND g.club_id=p_club_id ORDER BY g.id FOR UPDATE;
  PERFORM 1 FROM public.table_sessions s WHERE s.game_table_id=ANY(v_requested_scope)
    AND s.club_id=p_club_id AND s.closed_at IS NULL ORDER BY s.id FOR UPDATE;
  PERFORM 1 FROM public.dealer_rotation_schedule s WHERE s.table_id=ANY(v_requested_scope)
    AND s.club_id=p_club_id AND s.status IN ('predicted','announced','executing')
    ORDER BY s.id FOR UPDATE;
  PERFORM 1 FROM public.dealer_assignments a WHERE a.table_id=ANY(v_requested_scope)
    AND a.club_id=p_club_id AND a.released_at IS NULL ORDER BY a.id FOR UPDATE;
  v_valid_scope:=ARRAY[]::uuid[];
  v_rejected_scope:=ARRAY[]::uuid[];$old$;
 replacement text:=$new$  -- Tracker can already own the session when its deferred close needs the
  -- physical table. Release both locks on contention, reject just that table
  -- and let the next planner tick take a fresh snapshot.
  v_valid_scope:=ARRAY[]::uuid[];
  v_rejected_scope:=ARRAY[]::uuid[];
  FOREACH v_table IN ARRAY v_requested_scope LOOP
    BEGIN
      PERFORM 1 FROM public.game_tables g WHERE g.id=v_table
        AND g.club_id=p_club_id FOR UPDATE NOWAIT;
      PERFORM 1 FROM public.table_sessions s WHERE s.game_table_id=v_table
        AND s.club_id=p_club_id AND s.closed_at IS NULL ORDER BY s.id FOR UPDATE NOWAIT;
      v_valid_scope:=array_append(v_valid_scope,v_table);
    EXCEPTION WHEN lock_not_available THEN
      v_rejected_scope:=array_append(v_rejected_scope,v_table);
    END;
  END LOOP;
  v_requested_scope:=v_valid_scope;
  PERFORM 1 FROM public.dealer_rotation_schedule s WHERE s.table_id=ANY(v_requested_scope)
    AND s.club_id=p_club_id AND s.status IN ('predicted','announced','executing')
    ORDER BY s.id FOR UPDATE;
  PERFORM 1 FROM public.dealer_assignments a WHERE a.table_id=ANY(v_requested_scope)
    AND a.club_id=p_club_id AND a.released_at IS NULL ORDER BY a.id FOR UPDATE;
  v_valid_scope:=ARRAY[]::uuid[];$new$;
 patched text:=replace(original,replace(seam,chr(13),''),replace(replacement,chr(13),''));
BEGIN
 -- Reservation cleanup belongs to the canonical close path from 274.
 IF to_regprocedure('floor_private.clear_session_dealer_reservations274(uuid)') IS NULL THEN
  RAISE EXCEPTION 'rotation_close_requires_274';
 END IF;
 IF md5(original)<>'9bdfa9af6952724e87249c0bc7f1b876' OR original=patched THEN
  RAISE EXCEPTION 'rotation_close_fence_drift';
 END IF;
 EXECUTE patched;
END $migration$;
COMMIT;
