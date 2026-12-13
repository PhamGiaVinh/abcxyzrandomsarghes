-- Owner-gated. Undo only. Neither report capability is promoted.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $check$
BEGIN
 IF pg_catalog.to_regprocedure('public.undo_tracker_last_action_v1(uuid,uuid,uuid,uuid,bigint,uuid)') IS NULL
    OR pg_catalog.to_regprocedure('public._tracker_correction_uat_context(uuid,uuid,uuid,text)') IS NULL THEN
   RAISE EXCEPTION 'tracker correction prerequisite missing';
 END IF;
END $check$;
CREATE OR REPLACE FUNCTION public._tracker_correction_uat_context(
  p_tournament_id uuid,
  p_tournament_table_id uuid,
  p_hand_id uuid,
  p_capability text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_context record;
  v_assignment_count integer := 0;
  v_is_tracker boolean := false;
  v_is_floor boolean := false;
  v_scope_capability text;
BEGIN
  IF v_actor IS NULL OR p_tournament_id IS NULL OR p_tournament_table_id IS NULL
     OR p_hand_id IS NULL
     OR p_capability IS NULL OR p_capability NOT IN ('report_wrong_action', 'report_wrong_hand', 'undo_open_hand') THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'invalid_request');
  END IF;
  v_scope_capability := CASE
    WHEN p_capability = 'report_wrong_hand' THEN 'report_wrong_action'
    ELSE p_capability
  END;

  SELECT t.club_id, tt.game_table_id AS physical_table_id, tt.table_session_id,
         tt.status AS table_status, s.control_mode, s.control_epoch, s.closed_at,
         h.status AS hand_status, h.is_voided, h.source_revision,
         h.locked_by_user_id, h.locked_at
  INTO v_context
  FROM public.tournaments t
  JOIN public.tournament_tables tt
    ON tt.tournament_id = t.id AND tt.id = p_tournament_table_id
  JOIN public.table_sessions s
    ON s.id = tt.table_session_id AND s.tournament_id = t.id
   AND s.game_table_id = tt.game_table_id
  JOIN public.tournament_hands h
    ON h.id = p_hand_id AND h.tournament_id = t.id
   AND h.tournament_table_id = tt.id AND h.table_session_id = s.id
  WHERE t.id = p_tournament_id
  FOR SHARE OF t, tt, s, h;
  IF NOT FOUND OR v_context.table_status <> 'active' OR v_context.control_mode <> 'tracker'
     OR v_context.closed_at IS NOT NULL OR v_context.hand_status <> 'in_progress'
     OR COALESCE(v_context.is_voided, false) THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'stale_tracker_context');
  END IF;

  IF p_capability <> 'undo_open_hand' AND NOT EXISTS (
    SELECT 1 FROM public.tracker_correction_uat_scopes scope_row
    WHERE scope_row.club_id = v_context.club_id
      AND scope_row.tournament_id = p_tournament_id
      AND scope_row.tournament_table_id = p_tournament_table_id
      AND scope_row.user_id = v_actor
      AND scope_row.capability = v_scope_capability
      AND scope_row.enabled IS TRUE
      AND (scope_row.expires_at IS NULL OR scope_row.expires_at > pg_catalog.now())
  ) THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'uat_capability_disabled');
  END IF;

  v_is_tracker := COALESCE(public.is_club_tracker(v_actor, v_context.club_id), false);
  v_is_floor := COALESCE(public.is_club_floor(v_actor, v_context.club_id), false)
    OR COALESCE(public.is_club_owner(v_actor, v_context.club_id), false)
    OR COALESCE(public.is_club_admin(v_actor, v_context.club_id), false);
  IF p_capability = 'report_wrong_hand' THEN
    IF NOT v_is_tracker AND NOT v_is_floor THEN
      RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'actor_not_allowed');
    END IF;
    IF v_is_tracker AND NOT v_is_floor AND (
      v_context.locked_by_user_id IS DISTINCT FROM v_actor
      OR v_context.locked_at IS NULL
      OR v_context.locked_at <= pg_catalog.now() - public.tracker_lock_ttl()
    ) THEN
      RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'tracker_lock_not_owned');
    END IF;
  ELSIF p_capability = 'undo_open_hand' AND public.is_club_floor(v_actor,v_context.club_id) IS TRUE THEN
    IF v_context.locked_by_user_id IS DISTINCT FROM v_actor OR v_context.locked_at IS NULL
       OR v_context.locked_at <= pg_catalog.now() - public.tracker_lock_ttl() THEN
      RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'tracker_lock_not_owned');
    END IF;
  ELSE
    -- Existing action-level report and undo callers keep their original
    -- Tracker + exact Dealer assignment + live lock authority. Floor/Owner
    -- whole-hand reporting must never become edit or undo authority.
    IF NOT v_is_tracker THEN
      RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'actor_not_allowed');
    END IF;
    SELECT pg_catalog.count(*) INTO v_assignment_count
    FROM public.dealers d
    JOIN public.dealer_assignments da ON da.dealer_id = d.id
    JOIN public.dealer_attendance attendance ON attendance.id = da.attendance_id
    WHERE d.user_id = v_actor AND d.club_id = v_context.club_id
      AND d.status = 'active' AND da.table_id = v_context.physical_table_id
      AND da.table_session_id = v_context.table_session_id
      AND da.status = 'assigned' AND da.released_at IS NULL
      AND attendance.status IN ('checked_in', 'overtime')
      AND attendance.check_out_time IS NULL;
    IF v_assignment_count <> 1 THEN
      RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'dealer_assignment_not_unique');
    END IF;
    IF v_context.locked_by_user_id IS DISTINCT FROM v_actor
       OR v_context.locked_at IS NULL
       OR v_context.locked_at <= pg_catalog.now() - public.tracker_lock_ttl() THEN
      RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'tracker_lock_not_owned');
    END IF;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'ok', true, 'actor_user_id', v_actor, 'club_id', v_context.club_id,
    'physical_table_id', v_context.physical_table_id,
    'table_session_id', v_context.table_session_id,
    'control_epoch', v_context.control_epoch,
    'source_revision', v_context.source_revision,
    'actor_authority', CASE WHEN v_is_floor THEN 'floor' ELSE 'tracker' END,
    'capability', p_capability
  );
END;
$$;
COMMIT;
