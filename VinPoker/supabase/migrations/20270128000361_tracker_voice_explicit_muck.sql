-- Service-only finish. Retain original locks, session fences, receipt and record_hand checks.
BEGIN;
DO $migration$
DECLARE
  target regprocedure := 'public.commit_tracker_voice_finish_v0(uuid,uuid,uuid,uuid,text,text,text,text,text,text,text,text,text,jsonb)'::regprocedure;
  source text := replace(pg_get_functiondef(target),chr(13),'');
BEGIN
  IF md5(source) <> '3a0ce90325bc229ada7103893de6c3e4'
     OR has_function_privilege('authenticated',target,'EXECUTE')
     OR has_function_privilege('anon',target,'EXECUTE')
     OR NOT has_function_privilege('service_role',target,'EXECUTE') THEN
    RAISE EXCEPTION 'unexpected voice finish definition or ACL';
  END IF;
  source := replace(source,'  WITH player_state AS (',$guard$
  -- Under the existing hand lock, match the exact sorted list of live, unrevealed seats.
  -- Do not infer consent from missing cards, folded seats or a partial reveal.
  IF p_record_payload ? 'mucked_seats' THEN
    IF p_settlement_origin <> 'engine_showdown'
       OR p_record_payload->'mucked_seats' IS DISTINCT FROM (
         SELECT jsonb_agg(hp.seat_number ORDER BY hp.seat_number)
         FROM public.hand_players hp
         WHERE hp.hand_id = p_hand_id AND jsonb_array_length(COALESCE(hp.hole_cards,'[]'::jsonb)) = 0
           AND NOT EXISTS (SELECT 1 FROM public.hand_actions a WHERE a.hand_id = hp.hand_id
             AND a.player_id = hp.player_id AND a.entry_number = hp.entry_number AND a.action_type = 'fold')
       ) THEN
      RETURN jsonb_build_object('ok',false,'error','finish_invalid_muck');
    END IF;
  END IF;
  WITH player_state AS ($guard$);
  source := replace(source,'v_hole_count <> v_live_count',
    $check$v_hole_count = 0 OR v_hole_count + coalesce(jsonb_array_length(p_record_payload->'mucked_seats'),0) <> v_live_count$check$);
  source := replace(source,$old$'kind', 'finish_hand',$old$,
    $new$'mucked_seats', coalesce(p_record_payload->'mucked_seats','[]'::jsonb), 'kind', 'finish_hand',$new$);
  EXECUTE source;
END $migration$;
COMMIT;
