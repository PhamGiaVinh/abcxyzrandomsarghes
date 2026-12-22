BEGIN;
DO $rollback$
DECLARE
  target regprocedure := 'public.commit_tracker_voice_finish_v0(uuid,uuid,uuid,uuid,text,text,text,text,text,text,text,text,text,jsonb)'::regprocedure;
  source text := replace(pg_get_functiondef(target),chr(13),'');
BEGIN
  IF md5(source) <> '8f1d5502c6d32b52a785701fdbcba552' THEN
    RAISE EXCEPTION 'unexpected voice finish definition';
  END IF;
  source := regexp_replace(source,E'\n  -- Under the existing hand lock,.*?  WITH player_state AS \\(','  WITH player_state AS (','s');
  source := replace(source,
    $check$v_hole_count = 0 OR v_hole_count + coalesce(jsonb_array_length(p_record_payload->'mucked_seats'),0) <> v_live_count$check$,
    'v_hole_count <> v_live_count');
  source := replace(source,$new$'mucked_seats', coalesce(p_record_payload->'mucked_seats','[]'::jsonb), 'kind', 'finish_hand',$new$,
    $old$'kind', 'finish_hand',$old$);
  IF md5(source) <> '3a0ce90325bc229ada7103893de6c3e4' THEN
    RAISE EXCEPTION 'unexpected rollback result';
  END IF;
  EXECUTE source;
END $rollback$;
COMMIT;
