-- Maintain the Floor chip projection within the existing hand settlement transaction.
BEGIN;
DO $patch$
DECLARE
  target constant regprocedure := 'online_tournament_private.settle_hand_v1(uuid)'::regprocedure;
  original text := pg_get_functiondef(target);
  anchor constant text := '  UPDATE public.tournament_seats ps SET chip_count=hs.stack::int,';
  expanded constant text := $projection$  -- Floor participation compares the entry, active seat and per-entry chip count.
  -- Never overwrite a missing or divergent starting projection.
  DECLARE
    projected integer;
  BEGIN
    WITH changed AS (
      UPDATE public.tournament_chip_counts c
      SET chip_count = hs.stack::integer, updated_at = stamp
      FROM online_tournament_private.seat_bindings_v1 b
      JOIN public.tournament_entries e ON e.id = b.entry_id
      JOIN public.online_poker_hand_seats hs ON hs.seat_no = b.seat_no AND hs.user_id = e.player_id
      WHERE b.online_table_id = m.online_table_id AND hs.hand_id = p_hand_id
        AND e.tournament_id = m.tournament_id
        AND c.tournament_id = e.tournament_id AND c.player_id = e.player_id
        AND c.entry_number = e.entry_no
        AND c.chip_count = e.current_stack AND c.chip_count = hs.starting_stack
      RETURNING c.id
    )
    SELECT count(*) INTO projected FROM changed;
    IF projected IS DISTINCT FROM jsonb_array_length(m.starting_seats) THEN
      RAISE EXCEPTION 'tournament_settlement_projection_drift' USING ERRCODE = '23514';
    END IF;
  END;
$projection$ || anchor;
BEGIN
  IF md5(original) IS DISTINCT FROM '2689cc25f9b9ccd4cee30fdfcb180892' THEN
    RAISE EXCEPTION 'satellite_projection_source_drift';
  END IF;
  EXECUTE replace(original, anchor, expanded);
  IF md5(pg_get_functiondef(target)) IS DISTINCT FROM '6007e34d4aff7b7c8124b9f222b812b7' THEN
    RAISE EXCEPTION 'satellite_projection_patch_failed';
  END IF;
END
$patch$;
COMMIT;
