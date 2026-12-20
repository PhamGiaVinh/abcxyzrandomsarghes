-- Owner-gated CRITICAL. A rolled-back boundary refusal is definitive for Floor.
BEGIN;
DO $patch$
DECLARE fn regprocedure:='online_tournament_private.floor_move_bridge_v1(text,jsonb)'::regprocedure;
 body text; needle text; replacement text;
BEGIN
 IF md5(pg_get_functiondef(fn)) IS DISTINCT FROM 'ebef46a77ff00d57b49f50211fa0311a'
 OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=fn AND pg_get_userbyid(proowner)='postgres'
  AND prosecdef AND proconfig=ARRAY['search_path=""']::text[]) THEN
  RAISE EXCEPTION 'floor413_bridge_parent_drift';
 END IF;
 body:=pg_get_functiondef(fn);
 needle:=$n$ proof:=public.op_tournament_move_entry_v1(tour.id,entry_id,source.online_table_id,destination.online_table_id,
  (p_intent->>'seat')::integer,rt.runtime_epoch,entry_epoch,from_epoch,to_epoch,completed_round,p_intent->>'reason',request_id);$n$;
 replacement:=$n$ BEGIN
  proof:=public.op_tournament_move_entry_v1(tour.id,entry_id,source.online_table_id,destination.online_table_id,
   (p_intent->>'seat')::integer,rt.runtime_epoch,entry_epoch,from_epoch,to_epoch,completed_round,p_intent->>'reason',request_id);
 EXCEPTION WHEN SQLSTATE '55000' THEN
  -- Only this exact precondition is translated. The exception subtransaction
  -- has rolled back every nested effect; no receipt or queued move is adopted.
  IF SQLERRM='tournament_move_hand_boundary_required' THEN
   PERFORM online_tournament_private.assert_scope_v1(actor,tour.id,tour.club_id);
   RETURN jsonb_build_object('ok',false,'error','source_table_busy');
  END IF;
  RAISE;
 END;$n$;
 IF length(body)-length(replace(body,needle,''))<>length(needle) THEN
  RAISE EXCEPTION 'floor413_bridge_patch_not_unique';
 END IF;
 EXECUTE replace(body,needle,replacement);
END $patch$;
COMMIT;
