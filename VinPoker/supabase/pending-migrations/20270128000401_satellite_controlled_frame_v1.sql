-- Isolated TEST WIP: one current-authority controlled frame with canonical seats.
-- Read-only; no private-table grants, writer changes or production activation.
-- Rollback: stop this new UI consumer; this read-only API may remain installed.
BEGIN;
DO $parents$
DECLARE target record;
BEGIN
 FOR target IN SELECT * FROM(VALUES
  ('public.op_table_play_context_v1(uuid)','8e9e299633bedfcc0902e53ee0bc8bfc'),
  ('public.op_tournament_get_my_hole_cards_v1(uuid,uuid)','c7a571cd0d7f8191a10fc5f243dbb7b6'),
  ('public.op_tournament_table_state_v1(uuid)','c69a23283c9a51f82bc3d844926919e6'),
  ('public.op_get_my_hole_cards(uuid)','e61b48d6b69f40aa8e3ce6b05d37e62c'),
  ('online_tournament_private.can_read_table_v1(uuid)','61ae9468403a4ca81a5e1d2ebd5841c4'),
  ('online_tournament_private.can_read_hand_v1(uuid)','2f19d246f40a71fbf9b01d2203a65db5')
 )p(signature,digest)LOOP
  IF to_regprocedure(target.signature)IS NULL OR md5(pg_get_functiondef(to_regprocedure(target.signature)))IS DISTINCT FROM target.digest THEN
   RAISE EXCEPTION 'tournament_frame_parent_drift: %',target.signature;END IF;
 END LOOP;
END $parents$;
CREATE FUNCTION public.op_tournament_table_frame_v1(p_table_id uuid,p_expected_actor_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();context jsonb;final_context jsonb;tour uuid;hand jsonb;cards jsonb;seats jsonb;expected_count integer;
BEGIN
 IF actor IS NULL OR actor IS DISTINCT FROM p_expected_actor_id THEN
  RAISE EXCEPTION 'tournament_frame_actor_changed' USING ERRCODE='42501';END IF;
 -- Reuses the parent/runtime/table read-lock order and fresh current-role checks.
 context:=public.op_table_play_context_v1(p_table_id);
 IF context->>'mode'<>'tournament'OR(context->>'actorId')::uuid IS DISTINCT FROM actor THEN
  RAISE EXCEPTION 'tournament_frame_not_allowed' USING ERRCODE='42501';END IF;
 tour:=(context->'tournament'->>'tournamentId')::uuid;
 SELECT jsonb_build_object('id',h.id,'hand_no',h.hand_no::text,'state_version',h.state_version,'state',h.state)
  INTO hand FROM public.online_poker_hands h WHERE h.table_id=p_table_id AND h.status IN('dealing','betting','complete')
  ORDER BY h.hand_no DESC LIMIT 1 FOR SHARE;
 IF hand IS NULL AND context->'tournament'->>'handId'IS NOT NULL THEN
  RAISE EXCEPTION 'tournament_frame_hand_missing' USING ERRCODE='23514';END IF;
 IF EXISTS(SELECT 1 FROM online_tournament_private.seat_bindings_v1 b
   JOIN online_tournament_private.entries_v1 e ON e.entry_id=b.entry_id
   JOIN public.tournament_entries ce ON ce.id=e.entry_id
   WHERE b.online_table_id=p_table_id AND(e.tournament_id IS DISTINCT FROM tour OR ce.tournament_id IS DISTINCT FROM tour OR ce.player_id IS DISTINCT FROM e.player_id))THEN
  RAISE EXCEPTION 'tournament_frame_entry_drift' USING ERRCODE='23514';END IF;
 -- A historical zero-chip sitting rail is not the canonical attendance state.
 -- Keep a seated all-in with zero chips; exclude busted/cancelled/unconfirmed entries by status.
 SELECT count(*)INTO expected_count FROM online_tournament_private.seat_bindings_v1 b
  JOIN public.tournament_entries ce ON ce.id=b.entry_id
  WHERE b.online_table_id=p_table_id AND ce.status='seated';
 SELECT coalesce(jsonb_agg(jsonb_build_object('seat_no',b.seat_no,'user_id',e.player_id,'stack',ps.stack::text,
   'status',ps.status,'entryStatus',ce.status,'displayName',profile.display_name)ORDER BY b.seat_no),'[]'::jsonb)
  INTO seats FROM online_tournament_private.seat_bindings_v1 b
  JOIN online_tournament_private.entries_v1 e ON e.entry_id=b.entry_id AND e.tournament_id=tour
  JOIN public.tournament_entries ce ON ce.id=e.entry_id AND ce.tournament_id=tour AND ce.player_id=e.player_id AND ce.status='seated'
  JOIN public.online_poker_seats ps ON ps.table_id=b.online_table_id AND ps.seat_no=b.seat_no AND ps.user_id=e.player_id
    AND ps.status IN('sitting','sitting_out','active','folded','allin')
  LEFT JOIN public.profiles profile ON profile.id=e.player_id
  WHERE b.online_table_id=p_table_id;
 IF jsonb_array_length(seats)<>expected_count THEN
  RAISE EXCEPTION 'tournament_frame_seat_drift' USING ERRCODE='23514';END IF;
 IF hand IS NOT NULL THEN
  cards:=public.op_tournament_get_my_hole_cards_v1((hand->>'id')::uuid,actor);
 END IF;
 -- Current permission can be removed independently while the parent/hand waits.
 final_context:=public.op_table_play_context_v1(p_table_id);
 IF final_context->>'mode'<>'tournament'OR(final_context->>'actorId')::uuid IS DISTINCT FROM actor
   OR final_context->'tournament'->>'runtimeEpoch'IS DISTINCT FROM context->'tournament'->>'runtimeEpoch'
   OR final_context->'tournament'->>'tableEpoch'IS DISTINCT FROM context->'tournament'->>'tableEpoch' THEN
  RAISE EXCEPTION 'tournament_frame_scope_changed' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('version',1,'actorId',actor,'tableId',p_table_id,'context',final_context,'hand',hand,'seats',seats,'cards',cards);
END $$;
REVOKE ALL ON FUNCTION public.op_tournament_table_frame_v1(uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_table_frame_v1(uuid,uuid)TO authenticated;
COMMIT;
