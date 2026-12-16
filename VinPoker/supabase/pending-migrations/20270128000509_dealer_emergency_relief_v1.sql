BEGIN;
CREATE FUNCTION public.worker_reserve_emergency_relief_v1(
 p_club_id uuid, p_table_id uuid, p_session_id uuid, p_assignment_id uuid,
 p_version integer, p_attempt timestamptz, p_incoming uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='3s' AS $$
DECLARE
 a public.dealer_assignments%ROWTYPE;
 d public.dealer_attendance%ROWTYPE;
 lead_minutes integer;
 stamp timestamptz;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN
  RAISE EXCEPTION 'SWING_WORKER_FORBIDDEN' USING ERRCODE='42501';
 END IF;
 PERFORM floor_private.assert_dealer_acquisition_intent(p_club_id);
 PERFORM 1 FROM public.game_tables WHERE id=p_table_id AND club_id=p_club_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'EMERGENCY_TABLE_MISMATCH'; END IF;
 PERFORM 1 FROM public.table_sessions WHERE id=p_session_id AND game_table_id=p_table_id
  AND club_id=p_club_id AND closed_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'EMERGENCY_SESSION_MISMATCH'; END IF;
 SELECT pre_announce_minutes INTO lead_minutes FROM public.swing_config
 WHERE club_id=p_club_id AND table_type='tournament' AND rotation_planner_enabled IS NOT TRUE FOR SHARE;
 IF NOT FOUND OR coalesce(lead_minutes,3)<=0 THEN RAISE EXCEPTION 'EMERGENCY_CONFIG_INVALID'; END IF;
 lead_minutes:=coalesce(lead_minutes,3);
 SELECT * INTO a FROM public.dealer_assignments WHERE id=p_assignment_id AND club_id=p_club_id
  AND table_id=p_table_id AND table_session_id=p_session_id AND status='assigned'
  AND released_at IS NULL AND swing_processed_at IS NULL AND swing_in_progress
  AND last_swing_attempted_at=p_attempt AND version=p_version AND pre_assigned_attendance_id IS NULL
  AND attendance_id<>p_incoming FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public.dealer_rotation_schedule WHERE assignment_id=p_assignment_id
  AND status IN ('predicted','announced','executing')) THEN
  RETURN jsonb_build_object('outcome','assignment_changed');
 END IF;
 SELECT * INTO d FROM public.dealer_attendance WHERE id=p_incoming
  AND status='checked_in' AND current_state='available' AND check_out_time IS NULL
  AND pre_assigned_table_id IS NULL AND pre_assigned_at IS NULL FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.get_dealer_pool_eligible_attendance_v1(p_club_id,ARRAY[p_incoming]))
  OR EXISTS(SELECT 1 FROM public.dealer_assignments WHERE released_at IS NULL
   AND (attendance_id=p_incoming OR pre_assigned_attendance_id=p_incoming)
   AND status IN ('assigned','reserved','pre_assigned','on_break')) THEN
  RETURN jsonb_build_object('outcome','candidate_changed');
 END IF;
 stamp:=clock_timestamp();
 UPDATE public.dealer_assignments SET pre_assigned_attendance_id=p_incoming,pre_assigned_at=stamp,
  swing_due_at=stamp+make_interval(mins=>lead_minutes),is_emergency_pre_assign=true
 WHERE id=a.id RETURNING * INTO STRICT a;
 UPDATE public.dealer_attendance SET current_state='pre_assigned',pre_assigned_table_id=p_table_id,
  pre_assigned_at=stamp WHERE id=p_incoming RETURNING * INTO STRICT d;
 IF a.version IS DISTINCT FROM p_version+1 OR a.pre_assigned_attendance_id IS DISTINCT FROM p_incoming
  OR d.current_state IS DISTINCT FROM 'pre_assigned' OR d.pre_assigned_table_id IS DISTINCT FROM p_table_id
  OR d.pre_assigned_at IS DISTINCT FROM a.pre_assigned_at THEN RAISE EXCEPTION 'EMERGENCY_STATE_MISMATCH'; END IF;
 RETURN jsonb_build_object('outcome','reserved','version',a.version,'swing_at',a.swing_due_at,'delay_minutes',lead_minutes);
END;
$$;
REVOKE ALL ON FUNCTION public.worker_reserve_emergency_relief_v1(uuid,uuid,uuid,uuid,integer,timestamptz,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.worker_reserve_emergency_relief_v1(uuid,uuid,uuid,uuid,integer,timestamptz,uuid) TO service_role;
COMMIT;
