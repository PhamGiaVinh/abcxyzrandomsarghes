-- V09. Restore the exact 110 worker definition. Keep all receipts and assignments.
-- Pause rotation workers before recovery.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $migration$
DECLARE
  target regprocedure := 'public.worker_execute_rotation_slot_v1(uuid,integer,uuid,uuid,integer,uuid,timestamptz,integer,boolean,integer)'::regprocedure;
  original_hash constant text := '095f0741b34d185ac49053dd12331f80';
  anchor constant text := $anchor$ result:=result||jsonb_build_object('rotation_schedule_id',s.id,'rotation_completion','executed');$anchor$;
  addition constant text := $patch$ -- The executor and slot completion can each advance the assignment version.
 -- The original row remains locked from the versioned SELECT FOR UPDATE.
 -- Receipt replays return above this point and never touch a later attempt.
 IF a.swing_in_progress IS TRUE THEN
  UPDATE public.dealer_assignments AS outgoing
     SET swing_in_progress=false
   WHERE outgoing.id=a.id AND outgoing.club_id=a.club_id
     AND outgoing.table_id=a.table_id AND outgoing.table_session_id=a.table_session_id
     AND outgoing.attendance_id=a.attendance_id
     AND outgoing.last_swing_attempted_at IS NOT DISTINCT FROM a.last_swing_attempted_at
     AND outgoing.status IN ('completed','on_break')
     AND outgoing.released_at IS NOT NULL AND outgoing.swing_processed_at IS NOT NULL
     AND outgoing.pre_assigned_attendance_id IS NULL AND outgoing.swing_in_progress IS TRUE;
 END IF;
$patch$;
  definition text := replace(pg_get_functiondef(target),chr(13),'');
  candidate text;
  metadata jsonb;
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'reviewed_postgres_owner_required'; END IF;
  SELECT jsonb_build_array(proowner,proacl,proconfig,prosecdef) INTO STRICT metadata
    FROM pg_proc WHERE oid=target AND proowner='postgres'::regrole AND prosecdef;
  candidate := replace(definition,addition||anchor,anchor);
  IF candidate=definition OR md5(candidate)<>original_hash THEN
    RAISE EXCEPTION 'rotation_lock_recovery_drift';
  END IF;
  EXECUTE candidate;
  IF replace(pg_get_functiondef(target),chr(13),'') IS DISTINCT FROM candidate
     OR metadata IS DISTINCT FROM (SELECT jsonb_build_array(proowner,proacl,proconfig,prosecdef)
                                  FROM pg_proc WHERE oid=target) THEN
    RAISE EXCEPTION 'rotation_lock_definition_or_metadata_changed';
  END IF;
END;
$migration$;
COMMIT;
