-- Pending. One snapshot for the dealer's existing arrival list and optional elapsed time.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS (SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004847')
 OR to_regprocedure('public.dealer_get_table_arrivals_v1(uuid)') IS NULL
 OR NOT has_function_privilege('authenticated','public.dealer_get_table_arrivals_v1(uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'dealer_duty_catalog'; END IF;
 PERFORM a.current_state,a.check_in_time,a.check_out_time,b.break_start,b.break_end,b.assignment_id,
  b.club_id,b.attendance_id,m.dealer_id,m.attendance_id,m.club_id,m.break_start,m.break_end,m.status
 FROM public.dealer_attendance a,public.dealer_breaks b,public.dealer_meal_breaks m WHERE false;
END $$;

CREATE FUNCTION public.dealer_duty_time_v1(p_club uuid,p_dealer uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
 actor_id uuid := auth.uid();
 observed timestamptz := statement_timestamp();
 arrivals jsonb;
 attendance public.dealer_attendance%ROWTYPE;
 started timestamptz;
 kind text;
 assignment uuid;
 duty jsonb;
BEGIN
 IF actor_id IS NULL OR NOT EXISTS (
  SELECT FROM public.dealers d WHERE d.id=p_dealer AND d.user_id=actor_id AND d.club_id=p_club
    AND d.status='active' AND d.deleted_at IS NULL
 ) THEN RAISE insufficient_privilege USING MESSAGE='dealer_duty_unavailable'; END IF;
 arrivals := public.dealer_get_table_arrivals_v1(p_dealer);

 -- Ambiguous or missing attendance never supplies a timer.
 SELECT a.* INTO attendance FROM public.dealer_attendance a
 WHERE a.dealer_id=p_dealer AND a.status='checked_in' AND a.check_out_time IS NULL
 AND NOT EXISTS (SELECT FROM public.dealer_attendance other WHERE other.dealer_id=p_dealer
  AND other.status='checked_in' AND other.check_out_time IS NULL AND other.id<>a.id);

 IF attendance.current_state='assigned' AND jsonb_array_length(arrivals)=1
   AND NOT EXISTS (SELECT FROM public.dealer_breaks b LEFT JOIN public.dealer_assignments x ON x.id=b.assignment_id
     WHERE coalesce(b.attendance_id,x.attendance_id)=attendance.id AND b.break_end IS NULL)
   AND NOT EXISTS (SELECT FROM public.dealer_meal_breaks m WHERE m.attendance_id=attendance.id AND m.status='active')
 THEN
  -- An incoming acknowledgement can precede the canonical handover.
  SELECT 'table',a.assignment_id,greatest(a.acknowledged_at,a.dispatch_at)
  INTO kind,assignment,started
  FROM jsonb_to_recordset(arrivals) AS a(assignment_id uuid,attendance_id uuid,
    incoming boolean,acknowledged_at timestamptz,dispatch_at timestamptz)
  WHERE NOT a.incoming AND a.attendance_id=attendance.id AND a.acknowledged_at IS NOT NULL
    AND a.acknowledged_at>=attendance.check_in_time AND a.dispatch_at>=attendance.check_in_time;
 ELSIF attendance.current_state='on_break' AND jsonb_array_length(arrivals)=0
   AND NOT EXISTS (SELECT FROM public.dealer_assignments x WHERE x.attendance_id=attendance.id
      AND x.status='assigned' AND x.released_at IS NULL)
 THEN
  -- Never end a break by comparing the current time to its planned duration.
  WITH open_breaks AS (
   SELECT 'rest' AS category,b.break_start AS since,
     (b.club_id=p_club OR (b.club_id IS NULL AND x.club_id=p_club))
       AND (b.assignment_id IS NULL OR (x.club_id=p_club AND x.attendance_id=attendance.id
            AND x.released_at IS NOT NULL AND x.released_at<=b.break_start)) AS valid
   FROM public.dealer_breaks b LEFT JOIN public.dealer_assignments x ON x.id=b.assignment_id
   WHERE coalesce(b.attendance_id,x.attendance_id)=attendance.id AND b.break_end IS NULL
   UNION ALL
   SELECT 'meal',m.break_start,m.club_id=p_club AND m.dealer_id=p_dealer AND m.break_end IS NULL
   FROM public.dealer_meal_breaks m WHERE m.attendance_id=attendance.id AND m.status='active'
  )
  SELECT min(category),min(since) INTO kind,started FROM open_breaks HAVING count(*)=1 AND bool_and(valid);
 END IF;
 IF isfinite(started) AND started BETWEEN attendance.check_in_time AND observed THEN
  duty := jsonb_build_object('kind',kind,'assignment',assignment,'attendance',attendance.id,
   'started',started,'minutes',floor(extract(epoch FROM observed-started)/60));
 END IF;
 RETURN jsonb_build_object('actor',actor_id,'club',p_club,'dealer',p_dealer,'observed',observed,
  'rows',arrivals,'duty',duty);
END $$;
REVOKE ALL ON FUNCTION public.dealer_duty_time_v1(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.dealer_duty_time_v1(uuid,uuid) TO authenticated;
COMMIT;
