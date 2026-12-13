-- Requires the V04 intent table and v04_one_open_intent_v1. Deploy before the player UI.
-- Reads only the caller's current request. No quote creation, money or quota change.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';

CREATE FUNCTION public.get_my_open_buyin_intent_v1(p_tournament_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  actor uuid := auth.uid();
  request_id uuid;
BEGIN
  IF actor IS NULL OR p_tournament_id IS NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';
  END IF;
  request_id := (
    SELECT i.id
    FROM private.v04_intents_v1 i
    JOIN public.tournaments t ON t.id=i.tournament_id AND t.club_id=i.club_id
    WHERE i.player_id=actor AND i.tournament_id=p_tournament_id
      AND i.status IN ('open','funding','needs_review') AND t.deleted_at IS NULL
  );
  RETURN jsonb_build_object('player_id',actor,'tournament_id',p_tournament_id,'intent_id',request_id);
END;
$$;
REVOKE ALL ON FUNCTION public.get_my_open_buyin_intent_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.get_my_open_buyin_intent_v1(uuid) TO authenticated;
COMMIT;
