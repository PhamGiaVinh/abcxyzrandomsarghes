BEGIN;
SET LOCAL lock_timeout='5s';

-- Requires the exact session fence from 20270128000087.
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
 IF md5(original)<>'f1df3b68a09450501dc5f66a2644ec5b' OR original=patched THEN
  RAISE EXCEPTION 'rotation_close_fence_drift';
 END IF;
 EXECUTE patched;
END $migration$;


-- The planner only rewrites open tables. Retire this session's predictions
-- at close, while the session row still fences concurrent planner writes.
CREATE FUNCTION floor_private.retire_closed_session_predictions_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS (SELECT 1 FROM public.table_sessions other
            WHERE other.club_id=NEW.club_id AND other.game_table_id=NEW.game_table_id
              AND other.id<>NEW.id AND other.closed_at IS NULL) THEN
  RETURN NEW;
 END IF;

 -- Later slots have no assignment id. Require an exact session anchor before
 -- changing them, and never release announced/executing reservations here.
 UPDATE public.dealer_rotation_schedule r
 SET status='superseded', version=r.version+1, updated_at=now()
 WHERE r.club_id=NEW.club_id AND r.table_id=NEW.game_table_id
   AND r.status='predicted'
   AND EXISTS (
    SELECT 1 FROM public.dealer_rotation_schedule anchor
    JOIN public.dealer_assignments a ON a.id=anchor.assignment_id
      AND a.club_id=anchor.club_id AND a.table_id=anchor.table_id
    WHERE anchor.club_id=r.club_id AND anchor.table_id=r.table_id
      AND anchor.slot_index=0 AND anchor.status IN ('predicted','announced','executing')
      AND a.table_session_id=NEW.id
      AND (r.assignment_id IS NULL OR r.assignment_id=a.id)
   );
 RETURN NEW;
END $$;
ALTER FUNCTION floor_private.retire_closed_session_predictions_v1() OWNER TO postgres;
REVOKE ALL ON FUNCTION floor_private.retire_closed_session_predictions_v1()
 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_retire_closed_session_predictions_v1
 AFTER UPDATE OF closed_at ON public.table_sessions
 FOR EACH ROW WHEN (OLD.closed_at IS NULL AND NEW.closed_at IS NOT NULL)
 EXECUTE FUNCTION floor_private.retire_closed_session_predictions_v1();
COMMIT;
