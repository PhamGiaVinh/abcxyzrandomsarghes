-- Candidate only. Read the caller's current operational table independently of any planned shift.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
CREATE FUNCTION public.get_my_current_dealer_table_v1(p_club_id uuid, p_dealer_id uuid)
RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $body$
  SELECT CASE WHEN count(*) = 1 THEN min(g.table_number)::integer END
  FROM public.dealers d
  JOIN public.dealer_attendance a ON a.dealer_id = d.id
  JOIN public.dealer_shifts sh ON sh.id = a.shift_id AND sh.club_id = d.club_id
  JOIN public.dealer_assignments da ON da.attendance_id = a.id AND da.club_id = d.club_id
  JOIN public.table_sessions s ON s.id = da.table_session_id AND s.club_id = d.club_id
    AND s.game_table_id = da.table_id
  JOIN public.game_tables g ON g.id = s.game_table_id AND g.club_id = d.club_id
  WHERE d.user_id = auth.uid() AND d.id = p_dealer_id AND d.club_id = p_club_id
    AND d.status = 'active' AND a.check_in_time IS NOT NULL AND a.check_out_time IS NULL
    AND da.status = 'assigned' AND da.released_at IS NULL
    AND s.closed_at IS NULL AND g.table_number > 0;
$body$;
REVOKE ALL ON FUNCTION public.get_my_current_dealer_table_v1(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_my_current_dealer_table_v1(uuid,uuid) TO authenticated;
COMMIT;
