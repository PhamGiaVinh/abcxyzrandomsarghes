BEGIN;
DO $guard$
BEGIN
  IF md5(replace(pg_get_functiondef('public.dealer_get_table_arrivals_v1(uuid)'::regprocedure),
                 chr(13), '')) IS DISTINCT FROM 'fd860e2c4be4c3c1a0c67a11c38e47d7' THEN
    RAISE EXCEPTION 'Unexpected dealer arrival reader definition';
  END IF;
END;
$guard$;

CREATE OR REPLACE FUNCTION public.dealer_get_table_arrivals_v1(p_dealer_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.dealers d WHERE d.id = p_dealer_id
      AND d.user_id = auth.uid() AND d.deleted_at IS NULL AND d.status = 'active'
  ) THEN
    RAISE EXCEPTION 'dealer_arrival_forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'assignment_id', a.id, 'table_session_id', s.id,
      'table_name', g.table_name, 'acknowledged_at', ack.acknowledged_at,
      'attendance_id', dispatch.attendance_id, 'dispatch_at', dispatch.dispatch_at,
      'incoming', dispatch.incoming
    ) ORDER BY a.assigned_at, a.id), '[]'::jsonb)
    FROM public.dealer_assignments a
    CROSS JOIN LATERAL (VALUES
      (a.attendance_id, a.assigned_at, false),
      (a.pre_assigned_attendance_id, a.pre_assigned_at, true)
    ) dispatch(attendance_id, dispatch_at, incoming)
    JOIN public.dealer_attendance at ON at.id = dispatch.attendance_id
    JOIN public.dealers d ON d.id = at.dealer_id
    JOIN public.table_sessions s ON s.id = a.table_session_id
      AND s.game_table_id = a.table_id AND s.club_id = a.club_id AND s.closed_at IS NULL
    JOIN public.game_tables g ON g.id = a.table_id AND g.club_id = a.club_id
    LEFT JOIN LATERAL (
      SELECT recorded.acknowledged_at
      FROM floor_private.dealer_table_arrival_ack_v1 recorded
      WHERE recorded.table_session_id = s.id AND recorded.attendance_id = at.id
        AND recorded.dealer_id = d.id AND recorded.acknowledged_by = auth.uid()
        AND ((recorded.assignment_id = a.id AND recorded.dispatch_at = dispatch.dispatch_at
          AND recorded.incoming = dispatch.incoming)
        OR (NOT dispatch.incoming AND recorded.incoming
          AND recorded.handover_at = a.assigned_at AND EXISTS (
          -- Explicit canonical handover receipt; never infer continuity from
          -- elapsed time, same table or dealer name.
          SELECT 1 FROM public.swing_log log
          WHERE log.assignment_id = recorded.assignment_id AND log.club_id = a.club_id
            AND log.table_id = a.table_id AND log.outcome = 'swung'
            AND log.metadata->>'type' = 'pre_assigned_swing'
            AND log.metadata->>'new_assignment_id' = a.id::text
            AND log.metadata->>'incoming_attendance_id' = at.id::text
          UNION ALL
          -- Manual swings persist their receipt separately. The handover trigger
          -- already bound the pre-assigned attendance to this dispatch and session.
          SELECT 1 FROM public.dealer_swing_operator_requests req
          WHERE req.club_id = a.club_id AND req.table_id = a.table_id
            AND req.table_session_id = s.id AND req.assignment_id = recorded.assignment_id
            AND req.completed_at IS NOT NULL AND req.response->>'outcome' = 'swung'
            AND req.response->>'new_assignment_id' = a.id::text
        )))
      ORDER BY recorded.acknowledged_at LIMIT 1
    ) ack ON true
    WHERE d.id = p_dealer_id AND d.user_id = auth.uid() AND d.club_id = a.club_id
      AND at.status = 'checked_in' AND at.check_out_time IS NULL
      AND a.status = 'assigned' AND a.released_at IS NULL
      AND dispatch.dispatch_at IS NOT NULL
      AND (dispatch.incoming OR a.dealer_id IS NULL OR a.dealer_id = d.id)
      AND (NOT dispatch.incoming OR (at.current_state = 'pre_assigned'
        AND at.pre_assigned_table_id = a.table_id AND at.pre_assigned_at IS NOT NULL))
  );
END;
$function$;
COMMIT;
