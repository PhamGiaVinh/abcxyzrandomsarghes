BEGIN;
SET LOCAL lock_timeout = '5s';

-- Install only where the ordinary Floor bust is already enabled.
DO $guard$
BEGIN
  IF NOT has_function_privilege('authenticated',
    'public.floor_bust_player_v3(uuid,bigint,bigint,integer,uuid,text)', 'EXECUTE')
    OR EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace
               AND proname = 'floor_bust_player_v4') THEN
    RAISE EXCEPTION 'Unexpected Floor bust catalog';
  END IF;
END;
$guard$;

CREATE FUNCTION public.floor_bust_player_v4(
  p_entry_id uuid,
  p_expected_table_session_id uuid,
  p_expected_revision bigint,
  p_expected_control_epoch bigint,
  p_expected_chip_count integer,
  p_request_id uuid,
  p_reason text DEFAULT 'floor_bust'
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_result jsonb;
BEGIN
  IF v_actor IS NULL OR p_entry_id IS NULL OR p_expected_table_session_id IS NULL
     OR p_request_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_request');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.tournament_entries AS e
    JOIN public.tournaments AS t ON t.id = e.tournament_id
    WHERE e.id = p_entry_id
      AND floor_private.floor_table_v3_actor_is_tournament_operator(v_actor, t.club_id)
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'actor_not_allowed');
  END IF;

  -- The actor's original receipt remains replayable after the seat is released.
  -- V3 checks the other intent fields and retains its lock order and chip rules.
  IF NOT EXISTS (
    SELECT 1 FROM public.tournament_seats
    WHERE entry_id = p_entry_id AND table_session_id = p_expected_table_session_id AND is_active
  ) AND NOT EXISTS (
    SELECT 1 FROM floor_private.floor_table_v3_existing_receipt(
      v_actor, 'floor_bust_player_v3', p_request_id
    ) AS receipt
    WHERE receipt.result->>'table_session_id' = p_expected_table_session_id::text
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'table_session_mismatch');
  END IF;

  -- A move can commit while V3 waits for its locks. Check the locked outcome
  -- inside a subtransaction so a different session cannot keep any effects.
  BEGIN
    v_result := public.floor_bust_player_v3(
      p_entry_id, p_expected_revision, p_expected_control_epoch,
      p_expected_chip_count, p_request_id, p_reason
    );
    IF v_result->>'ok' = 'true' AND (
      v_result->>'table_session_id' IS DISTINCT FROM p_expected_table_session_id::text
      OR v_result->>'entry_id' IS DISTINCT FROM p_entry_id::text
    ) THEN
      RAISE EXCEPTION USING ERRCODE = 'VP519', MESSAGE = 'table_session_mismatch';
    END IF;
    RETURN v_result;
  EXCEPTION WHEN SQLSTATE 'VP519' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'table_session_mismatch');
  END;
END;
$function$;

ALTER FUNCTION public.floor_bust_player_v4(uuid,uuid,bigint,bigint,integer,uuid,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.floor_bust_player_v4(uuid,uuid,bigint,bigint,integer,uuid,text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.floor_bust_player_v4(uuid,uuid,bigint,bigint,integer,uuid,text) TO authenticated;
-- Keep the internal V3 call for the existing exact-seat operation.
REVOKE EXECUTE ON FUNCTION public.floor_bust_player_v3(uuid,bigint,bigint,integer,uuid,text) FROM authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
