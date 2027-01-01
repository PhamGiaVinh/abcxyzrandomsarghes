-- Pending, never replace an existing hosted reader. Check catalog before scheduling.
-- Compensation after rolling back dependent clients: revoke EXECUTE from
-- authenticated and drop only public.get_tracker_table_locks(uuid,uuid).
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $guard$
BEGIN
  IF current_user <> 'postgres' OR EXISTS (
    SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace
      AND proname = 'get_tracker_table_locks'
  ) THEN RAISE EXCEPTION 'tracker_lock_reader_owner_or_collision'; END IF;
END $guard$;

CREATE FUNCTION public.get_tracker_table_locks(p_tournament_id uuid, p_actor_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $reader$
DECLARE
  actor uuid := auth.uid();
  club uuid;
  locks jsonb;
BEGIN
  IF actor IS NULL OR actor IS DISTINCT FROM p_actor_user_id
     OR auth.jwt()->>'role' IS DISTINCT FROM 'authenticated' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'actor_not_allowed');
  END IF;
  SELECT club_id INTO club FROM public.tournaments
    WHERE id = p_tournament_id AND deleted_at IS NULL;
  IF club IS NULL OR NOT (public.is_club_tracker(actor, club) IS TRUE
                      OR public.is_club_floor(actor, club) IS TRUE) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'actor_not_authorized');
  END IF;

  SELECT jsonb_agg(jsonb_build_object(
    'table_id', s.game_table_id,
    'hand_id', h.id,
    'locked_by_user_id', h.locked_by_user_id,
    'locked_by_name', coalesce(p.display_name, 'Người dùng khác'),
    'is_self', h.locked_by_user_id IS NOT DISTINCT FROM actor,
    'heartbeat_age_seconds', floor(extract(epoch FROM (now() - h.locked_at))),
    'is_stale', h.locked_by_user_id IS NULL OR h.locked_at IS NULL
                OR h.locked_at <= now() - public.tracker_lock_ttl()
  ) ORDER BY s.game_table_id, h.id) INTO locks
  FROM public.tournament_hands h
  JOIN public.tournament_tables t ON t.id = h.tournament_table_id
    AND t.tournament_id = h.tournament_id AND t.status = 'active'
  JOIN public.table_sessions s ON s.id = h.table_session_id AND s.id = t.table_session_id
    AND s.tournament_id = h.tournament_id AND s.club_id = club
    AND s.game_table_id = t.game_table_id AND s.closed_at IS NULL AND s.control_mode = 'tracker'
  LEFT JOIN public.profiles p ON p.user_id = h.locked_by_user_id
  WHERE h.tournament_id = p_tournament_id AND h.status = 'in_progress'
    AND NOT coalesce(h.is_voided, false);

  RETURN jsonb_build_object('ok', true, 'locks', coalesce(locks, '[]'::jsonb));
END $reader$;
REVOKE ALL ON FUNCTION public.get_tracker_table_locks(uuid,uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_tracker_table_locks(uuid,uuid) TO authenticated;
COMMIT;
