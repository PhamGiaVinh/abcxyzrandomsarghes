-- Owner-gated CRITICAL. Exact Floor intent -> existing canonical game move.
BEGIN;
DO $$ BEGIN
 IF to_regprocedure('online_tournament_private.floor_move_bridge_v1(text,jsonb)') IS NOT NULL
 OR md5(pg_get_functiondef('public.move_player_seat_v4(uuid,uuid,uuid,uuid,uuid,integer,bigint,bigint,bigint,bigint,text,uuid)'::regprocedure)) IS DISTINCT FROM 'ed112e95979860616f9fc8834f2193fb'
 OR md5(pg_get_functiondef('public.move_player_seat_v5(uuid,uuid,uuid,uuid,uuid,integer,bigint,bigint,bigint,bigint,text,uuid)'::regprocedure)) IS DISTINCT FROM '6aef2426b4fa03777dc360885b1376cb'
 OR md5(pg_get_functiondef('public.op_tournament_move_entry_v1(uuid,uuid,uuid,uuid,integer,bigint,bigint,bigint,bigint,bigint,text,uuid)'::regprocedure)) IS DISTINCT FROM 'dcae51dacb8fd1b7d7fff13c3c603c99'
 THEN RAISE EXCEPTION 'floor_canonical_move_parent_drift'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid IN(
  'public.move_player_seat_v4(uuid,uuid,uuid,uuid,uuid,integer,bigint,bigint,bigint,bigint,text,uuid)'::regprocedure,
  'public.move_player_seat_v5(uuid,uuid,uuid,uuid,uuid,integer,bigint,bigint,bigint,bigint,text,uuid)'::regprocedure)
  AND(pg_get_userbyid(p.proowner)<>'postgres' OR NOT p.prosecdef OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[]))
 THEN RAISE EXCEPTION 'floor_canonical_move_parent_metadata_drift'; END IF;
END $$;

CREATE FUNCTION online_tournament_private.floor_move_bridge_v1(p_operation text,p_intent jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 actor uuid:=auth.uid(); entry_id uuid:=(p_intent->>'entry')::uuid;
 source_id uuid:=(p_intent->>'source')::uuid; destination_id uuid:=(p_intent->>'destination')::uuid;
 source_session_id uuid:=(p_intent->>'source_session')::uuid;
 destination_session_id uuid:=(p_intent->>'destination_session')::uuid;
 request_id uuid:=(p_intent->>'request_id')::uuid;
 fingerprint text:=(p_intent-'request_id')::text;
 tour public.tournaments%ROWTYPE; rt online_tournament_private.runtimes_v1%ROWTYPE;
 source online_tournament_private.physical_tables_v1%ROWTYPE;
 destination online_tournament_private.physical_tables_v1%ROWTYPE;
 from_session public.table_sessions%ROWTYPE; to_session public.table_sessions%ROWTYPE;
 prior record; proof jsonb; result jsonb; completed_round bigint;
 entry_epoch bigint; from_epoch bigint; to_epoch bigint;
BEGIN
 IF actor IS NULL OR p_operation NOT IN('move_player_seat_v4','move_player_seat_v5')
 OR entry_id IS NULL OR source_id IS NULL OR destination_id IS NULL OR source_session_id IS NULL
 OR destination_session_id IS NULL OR request_id IS NULL
 OR (p_intent->>'seat') IS NULL OR (p_intent->>'source_revision') IS NULL
 OR (p_intent->>'destination_revision') IS NULL OR (p_intent->>'source_epoch') IS NULL
 OR (p_intent->>'destination_epoch') IS NULL OR nullif(btrim(p_intent->>'reason'),'') IS NULL THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_request');
 END IF;
 SELECT t.* INTO tour FROM public.tournaments t JOIN public.tournament_entries e ON e.tournament_id=t.id WHERE e.id=entry_id;
 PERFORM online_tournament_private.assert_scope_v1(actor,tour.id,tour.club_id);
 -- Same canonical request lock precedes every Floor receipt lock, including retries.
 PERFORM pg_advisory_xact_lock(hashtextextended('online-tournament-move:'||actor||':'||request_id,0));
 IF p_operation='move_player_seat_v5' THEN
  PERFORM floor_private.floor_table_v3_lock_receipt(actor,'move_player_seat_v5',request_id);
 END IF;
 PERFORM floor_private.floor_table_v3_lock_receipt(actor,'move_player_seat_v4',request_id);
 PERFORM floor_private.floor_table_v3_lock_receipt(actor,'move_player_seat_v2',request_id);
 PERFORM floor_private.floor_table_v3_lock_receipt(actor,'floor_queue_tracker_move_v1',request_id);
 SELECT * INTO prior FROM floor_private.floor_table_v3_existing_receipt(actor,p_operation,request_id);
 IF FOUND THEN
  PERFORM online_tournament_private.assert_scope_v1(actor,tour.id,tour.club_id);
  IF prior.request_fingerprint<>fingerprint THEN RETURN jsonb_build_object('ok',false,'error','IDEMPOTENCY_CONFLICT'); END IF;
  RETURN prior.result;
 END IF;
 IF EXISTS(SELECT 1 FROM floor_private.floor_table_v3_existing_receipt(actor,'move_player_seat_v4',request_id))
 OR EXISTS(SELECT 1 FROM floor_private.floor_table_v3_existing_receipt(actor,'move_player_seat_v2',request_id))
 OR EXISTS(SELECT 1 FROM floor_private.floor_table_v3_existing_receipt(actor,'floor_queue_tracker_move_v1',request_id)) THEN
  PERFORM online_tournament_private.assert_scope_v1(actor,tour.id,tour.club_id);
  RETURN jsonb_build_object('ok',false,'error','IDEMPOTENCY_CONFLICT');
 END IF;
 PERFORM 1 FROM public.tournaments WHERE id=tour.id FOR UPDATE;
 SELECT * INTO rt FROM online_tournament_private.runtimes_v1 WHERE tournament_id=tour.id FOR UPDATE;
 PERFORM online_tournament_private.assert_scope_v1(actor,tour.id,tour.club_id);
 SELECT * INTO source FROM online_tournament_private.physical_tables_v1 WHERE tournament_id=tour.id AND tournament_table_id=source_id AND table_session_id=source_session_id;
 SELECT * INTO destination FROM online_tournament_private.physical_tables_v1 WHERE tournament_id=tour.id AND tournament_table_id=destination_id AND table_session_id=destination_session_id;
 IF source.online_table_id IS NULL OR destination.online_table_id IS NULL THEN
  RETURN jsonb_build_object('ok',false,'error','table_session_mismatch');
 END IF;
 PERFORM 1 FROM public.game_tables WHERE id IN(source.game_table_id,destination.game_table_id)ORDER BY id FOR UPDATE;
 PERFORM 1 FROM public.table_sessions WHERE id IN(source_session_id,destination_session_id)ORDER BY game_table_id,id FOR UPDATE;
 PERFORM 1 FROM public.tournament_tables WHERE id IN(source_id,destination_id)ORDER BY id FOR UPDATE;
 SELECT * INTO from_session FROM public.table_sessions WHERE id=source_session_id;
 SELECT * INTO to_session FROM public.table_sessions WHERE id=destination_session_id;
 IF from_session.closed_at IS NOT NULL OR to_session.closed_at IS NOT NULL
 OR NOT EXISTS(SELECT 1 FROM public.tournament_tables WHERE id=source_id AND status='active' AND table_session_id=source_session_id)
 OR NOT EXISTS(SELECT 1 FROM public.tournament_tables WHERE id=destination_id AND status='active' AND table_session_id=destination_session_id) THEN
  RETURN jsonb_build_object('ok',false,'error','table_session_not_active');
 END IF;
 IF from_session.control_epoch IS DISTINCT FROM (p_intent->>'source_epoch')::bigint
 OR to_session.control_epoch IS DISTINCT FROM (p_intent->>'destination_epoch')::bigint THEN
  RETURN jsonb_build_object('ok',false,'error','STALE_CONTROL_EPOCH');
 END IF;
 IF from_session.revision IS DISTINCT FROM (p_intent->>'source_revision')::bigint
 OR to_session.revision IS DISTINCT FROM (p_intent->>'destination_revision')::bigint THEN
  RETURN jsonb_build_object('ok',false,'error','STALE_STATE');
 END IF;
 -- Existing Floor UI permits selecting the current seat. Preserve its exact
 -- no-op receipt; it neither relocates a binding nor consumes a canonical move.
 IF source_id=destination_id AND EXISTS(
  SELECT 1 FROM online_tournament_private.seat_bindings_v1 b
  JOIN public.tournament_entries e ON e.id=b.entry_id
  JOIN public.tournament_seats seat ON seat.id=e.seat_id AND seat.entry_id=e.id
  WHERE b.entry_id=(p_intent->>'entry')::uuid AND b.online_table_id=source.online_table_id
   AND b.seat_no=(p_intent->>'seat')::integer AND seat.seat_number=b.seat_no
   AND seat.tournament_table_id=source_id AND seat.table_session_id=source_session_id
   AND seat.is_active AND e.status='seated') THEN
  PERFORM online_tournament_private.assert_physical_table_v1(source.online_table_id);
  PERFORM online_tournament_private.assert_entry_projection_v1(tour.id,false);
  result:=jsonb_build_object('ok',true,'already_there',true,'entry_id',entry_id,
   'tournament_table_id',source_id,'table_session_id',source_session_id,
   'seat_number',(p_intent->>'seat')::integer,'revision',from_session.revision,
   'reason',p_intent->>'reason','request_id',request_id);
  PERFORM floor_private.floor_table_v3_save_receipt(actor,p_operation,request_id,fingerprint,result);
  PERFORM online_tournament_private.assert_scope_v1(actor,tour.id,tour.club_id);
  RETURN result;
 END IF;
 SELECT round_no INTO completed_round FROM online_tournament_private.rounds_v1 WHERE tournament_id=tour.id ORDER BY round_no DESC LIMIT 1;
 SELECT table_epoch INTO from_epoch FROM online_tournament_private.table_bindings_v1 WHERE online_table_id=source.online_table_id;
 SELECT table_epoch INTO to_epoch FROM online_tournament_private.table_bindings_v1 WHERE online_table_id=destination.online_table_id;
 SELECT b.entry_epoch INTO entry_epoch FROM online_tournament_private.seat_bindings_v1 b WHERE b.entry_id=(p_intent->>'entry')::uuid;
 proof:=public.op_tournament_move_entry_v1(tour.id,entry_id,source.online_table_id,destination.online_table_id,
  (p_intent->>'seat')::integer,rt.runtime_epoch,entry_epoch,from_epoch,to_epoch,completed_round,p_intent->>'reason',request_id);
 result:=proof->'canonical';
 IF proof->>'status' IS DISTINCT FROM 'moved' OR result->>'ok' IS DISTINCT FROM 'true' THEN
  RAISE EXCEPTION 'floor_canonical_move_proof_missing';
 END IF;
 IF p_operation='move_player_seat_v5' THEN
  PERFORM floor_private.floor_table_v3_save_receipt(actor,p_operation,request_id,fingerprint,result);
 END IF;
 PERFORM online_tournament_private.assert_scope_v1(actor,tour.id,tour.club_id);
 RETURN result;
END $$;
ALTER FUNCTION online_tournament_private.floor_move_bridge_v1(text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION online_tournament_private.floor_move_bridge_v1(text,jsonb) FROM PUBLIC,anon,authenticated,service_role;

DO $patch$
DECLARE op text; fn regprocedure; body text; needle text; replacement text;
BEGIN
 FOREACH op IN ARRAY ARRAY['move_player_seat_v4','move_player_seat_v5'] LOOP
  fn:=('public.'||op||'(uuid,uuid,uuid,uuid,uuid,integer,bigint,bigint,bigint,bigint,text,uuid)')::regprocedure;
  body:=pg_get_functiondef(fn);
  needle:=' PERFORM floor_private.floor_table_v3_lock_receipt(actor,'''||op||''',p_request_id);';
  IF length(body)-length(replace(body,needle,''))<>length(needle) THEN RAISE EXCEPTION 'floor_move_bridge_patch_not_unique'; END IF;
  replacement:=$n$ IF EXISTS(SELECT 1 FROM online_tournament_private.runtimes_v1 r JOIN public.tournament_entries e ON e.tournament_id=r.tournament_id WHERE e.id=p_entry_id)
 AND NOT EXISTS(SELECT 1 FROM online_tournament_private.move_contexts_v1 c WHERE c.transaction_id=txid_current() AND c.backend_pid=pg_backend_pid() AND c.entry_id=p_entry_id) THEN
  RETURN online_tournament_private.floor_move_bridge_v1('$n$||op||$n$',fingerprint::jsonb||jsonb_build_object('request_id',p_request_id));
 END IF;
$n$||needle;
  EXECUTE replace(body,needle,replacement);
 END LOOP;
END $patch$;
COMMIT;
