-- PG17 isolated fixture only. Pass the outgoing assignment of a just-executed
-- scheduled swap as -v outgoing_id=... . Run once per break/completed path.
BEGIN;
SET LOCAL ROLE service_role;
SET LOCAL request.jwt.claims='{"role":"service_role"}';
SET LOCAL test.outgoing_id=:'outgoing_id';
DO $check$
DECLARE
  old_id uuid := current_setting('test.outgoing_id')::uuid;
  slot public.dealer_rotation_schedule%ROWTYPE;
  previous public.dealer_assignments%ROWTYPE;
  successor public.dealer_assignments%ROWTYPE;
  receipt jsonb;
  intent jsonb;
  replay jsonb;
BEGIN
  SELECT * INTO STRICT slot FROM public.dealer_rotation_schedule
    WHERE assignment_id=old_id AND status='executed' AND reason ? 'execution_receipt_v1';
  receipt := slot.reason->'execution_receipt_v1';
  intent := receipt->'payload';
  SELECT * INTO STRICT previous FROM public.dealer_assignments WHERE id=old_id;
  SELECT * INTO STRICT successor FROM public.dealer_assignments
    WHERE id=(receipt#>>'{result,new_assignment_id}')::uuid;
  IF previous.released_at IS NULL OR previous.swing_processed_at IS NULL
     OR previous.swing_in_progress IS DISTINCT FROM false
     OR previous.status IS DISTINCT FROM
       (CASE WHEN (intent->>'send_to_break')::boolean THEN 'on_break' ELSE 'completed' END)
     OR previous.pre_assigned_attendance_id IS NOT NULL THEN
    RAISE EXCEPTION 'outgoing assignment still busy or incomplete';
  END IF;
  IF successor.status IS DISTINCT FROM 'assigned' OR successor.released_at IS NOT NULL
     OR successor.attendance_id IS DISTINCT FROM (intent->>'incoming')::uuid
     OR successor.table_session_id IS DISTINCT FROM (intent->>'session_id')::uuid
     OR (successor.club_id,successor.table_id,successor.table_session_id) IS DISTINCT FROM
        (previous.club_id,previous.table_id,previous.table_session_id) THEN
    RAISE EXCEPTION 'incorrect successor or session';
  END IF;
  replay := public.worker_execute_rotation_slot_v1(
    slot.id,(intent->>'schedule_version')::integer,previous.table_session_id,
    old_id,(intent->>'assignment_version')::integer,successor.attendance_id,
    (intent->>'swing_due_at')::timestamptz,(intent->>'duration')::integer,
    (intent->>'send_to_break')::boolean,(intent->>'break_duration')::integer);
  IF replay IS DISTINCT FROM receipt->'result'
     OR (SELECT to_jsonb(a) FROM public.dealer_assignments a WHERE id=old_id) IS DISTINCT FROM to_jsonb(previous)
     OR (SELECT to_jsonb(a) FROM public.dealer_assignments a WHERE id=successor.id) IS DISTINCT FROM to_jsonb(successor)
     OR (SELECT to_jsonb(s) FROM public.dealer_rotation_schedule s WHERE id=slot.id) IS DISTINCT FROM to_jsonb(slot) THEN
    RAISE EXCEPTION 'scheduled replay changed assignment or receipt';
  END IF;
END;
$check$;
ROLLBACK;
