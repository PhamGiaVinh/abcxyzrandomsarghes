-- CRITICAL draft409: use the unique authenticated user key for player labels.
-- Exactly two read-join predicates change; parent authorization, cards and writes retained.
BEGIN;
DO $parents$ DECLARE p record;BEGIN FOR p IN SELECT * FROM(VALUES ('public.op_tournament_table_frame_v1(uuid,uuid)','aa2b0db6607a600f25fd4b22f7fc7293'),('public.op_tournament_get_result_controls_v1(uuid,uuid,uuid)','711c9c1d37c3ffd4f5b4e2ea56dfc5fc'))x(signature,digest)LOOP IF to_regprocedure(p.signature)IS NULL OR md5(pg_get_functiondef(to_regprocedure(p.signature)))IS DISTINCT FROM p.digest THEN RAISE EXCEPTION 'tournament_profile_identity_parent_drift: %',p.signature;END IF;END LOOP;IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.profiles'::regclass AND contype='u'AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.profiles'::regclass AND attname='user_id'AND NOT attisdropped)]::smallint[])OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.profiles'::regclass AND contype='f'AND confrelid='auth.users'::regclass AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.profiles'::regclass AND attname='user_id'AND NOT attisdropped)]::smallint[] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='auth.users'::regclass AND attname='id'AND NOT attisdropped)]::smallint[])THEN RAISE EXCEPTION 'tournament_profile_user_key_drift';END IF;END $parents$;
CREATE OR REPLACE FUNCTION public.op_tournament_table_frame_v1(p_table_id uuid, p_expected_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  LEFT JOIN public.profiles profile ON profile.user_id=e.player_id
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
END $function$;
CREATE OR REPLACE FUNCTION public.op_tournament_get_result_controls_v1(p_tournament_id uuid, p_expected_actor_id uuid, p_expected_club_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE raw jsonb;roster jsonb;c jsonb;r jsonb;proof jsonb;floor_allowed boolean;close_allowed boolean;
BEGIN
 PERFORM online_tournament_private.assert_result_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id,'read');
 raw:=public.op_get_tournament_result_v1(p_tournament_id);
 -- The parent retains its runtime share lock and hides TD case data from Cashier.
 SELECT coalesce(jsonb_agg(jsonb_build_object('entryId',saved.entry_id,'playerId',saved.player_id,
  'displayName',profile.display_name,'status',e.status,'stack',e.current_stack::text,'position',e.finished_place)
  ORDER BY saved.entry_id),'[]'::jsonb)INTO roster
  FROM online_tournament_private.entries_v1 saved
  JOIN public.tournament_entries e ON e.id=saved.entry_id AND e.tournament_id=saved.tournament_id AND e.player_id=saved.player_id
  LEFT JOIN public.profiles profile ON profile.user_id=saved.player_id WHERE saved.tournament_id=p_tournament_id;
 IF jsonb_array_length(roster)<>(SELECT count(*)FROM online_tournament_private.entries_v1 WHERE tournament_id=p_tournament_id)THEN
  RAISE EXCEPTION 'tournament_result_entry_drift' USING ERRCODE='23514';END IF;
 floor_allowed:=EXISTS(SELECT 1 FROM public.clubs WHERE id=p_expected_club_id AND owner_id=p_expected_actor_id)
  OR public.is_club_floor(p_expected_actor_id,p_expected_club_id);
 close_allowed:=EXISTS(SELECT 1 FROM public.clubs WHERE id=p_expected_club_id AND owner_id=p_expected_actor_id)
  OR EXISTS(SELECT 1 FROM public.club_cashiers WHERE club_id=p_expected_club_id AND user_id=p_expected_actor_id);
 c:=nullif(raw->'case','null'::jsonb);r:=nullif(raw->'result','null'::jsonb);
 proof:=jsonb_build_object('version',1,'actorId',p_expected_actor_id,'clubId',p_expected_club_id,'tournamentId',p_tournament_id,
  'phase',raw->'phase','runtimeEpoch',raw->'runtimeEpoch','entries',roster,
  'case',CASE WHEN c IS NULL THEN NULL ELSE jsonb_build_object('caseId',c->'case_id','roundNo',c->>'round_no',
   'runtimeEpoch',c->>'runtime_epoch','ticketTotal',c->'ticket_total','survivorCount',c->'survivor_count',
   'needsTd',c->'needs_td','survivors',c->'survivors','candidates',c->'candidates')END,
  'result',CASE WHEN r IS NULL THEN NULL ELSE jsonb_build_object('resultId',r->'result_id','revision',r->>'revision',
   'caseId',r->'case_id','runtimeEpochBefore',r->>'runtime_epoch_before','runtimeEpochAfter',r->>'runtime_epoch_after',
   'rankedEntries',r->'ranked_entries','awards',r->'awards','reason',r->'reason','lockedBy',r->'locked_by','lockedAt',r->'locked_at')END,
  'financiallyClosed',nullif(raw->'closeReport','null'::jsonb)IS NOT NULL,'issued',raw->'issued',
  'canLock',floor_allowed AND raw->>'phase'='awaiting_td'AND r IS NULL AND c IS NOT NULL,
  'canClose',close_allowed AND r IS NOT NULL AND nullif(raw->'closeReport','null'::jsonb)IS NULL,
  'canIssue',floor_allowed AND r IS NOT NULL AND nullif(raw->'closeReport','null'::jsonb)IS NOT NULL AND raw->>'issued'='false');
 PERFORM online_tournament_private.assert_result_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id,'read');
 RETURN proof;
END $function$;
COMMIT;
