-- HOLD. Requires 20270120000003. Quiesce Final seating before apply or recovery.
-- Use the selected flight seat when the bag has no name. No backfill.
-- Recovery: recovery/20270121003657_multiday_final_seat_name_v1.rollback.sql
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
DO $patch$
DECLARE
  target regprocedure := 'public.multi_day_seat_final_v1(uuid,uuid,uuid,integer,integer,uuid)'::regprocedure;
  original text;
  updated text;
  attrs jsonb;
BEGIN
  SELECT p.prosrc, jsonb_build_array(p.proowner,p.proacl,p.proconfig,p.prosecdef)
    INTO STRICT original, attrs FROM pg_proc p
    WHERE p.oid=target AND p.prosecdef AND p.proconfig=ARRAY['search_path=""'] AND p.prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql') AND p.proowner='postgres'::regrole;
  updated := replace(original,chr(13),'');
  IF current_user <> 'postgres' OR
     encode(sha256(convert_to(updated,'UTF8')),'hex') <> '39ef0735eff6494edc9de7933d4e6306efec235919a69213f6223f71fbc26f9e' THEN
    RAISE EXCEPTION 'multi_day_final_name_parent_drift';
  END IF;
  updated := replace(updated,replace($from$SELECT b.player_name INTO v_name FROM pg_catalog.jsonb_array_elements(v_part.source_bags) x
   JOIN public.chip_bag b ON b.id=(x->>'bagId')::uuid LIMIT 1;$from$,chr(13),''),replace($to$SELECT coalesce(nullif(pg_catalog.btrim(b.player_name),''),nullif(pg_catalog.btrim(s.player_name),''))
 INTO v_name
 FROM pg_catalog.jsonb_array_elements(v_part.source_bags) x
 JOIN public.chip_bag b ON b.id=(x->>'bagId')::uuid AND b.player_id=p_player_id
 JOIN public.multi_day_flight_roster_v1 r
   ON r.flight_tournament_id=b.tournament_id AND r.player_id=p_player_id
   AND r.entry_id=(x->>'sourceEntryId')::uuid
 JOIN public.tournament_seats s ON s.id=r.seat_id AND s.tournament_id=r.flight_tournament_id
   AND s.player_id=r.player_id AND s.entry_id=r.entry_id
 WHERE v_part.selected_bag_id IS NULL OR b.id=v_part.selected_bag_id
 ORDER BY b.id LIMIT 1;
 IF v_name IS NULL THEN
   RAISE EXCEPTION 'multi_day_final_source_name_missing' USING ERRCODE='23514';
 END IF;$to$,chr(13),''));
  IF encode(sha256(convert_to(updated,'UTF8')),'hex') <> '6abb73128d0bb894dad54402496aef57cde54c12f6810a64bcd4cc6e78288a4e' THEN
    RAISE EXCEPTION 'multi_day_final_name_patch_drift';
  END IF;
  EXECUTE replace(pg_get_functiondef(target),original,updated);
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p WHERE p.oid=target AND p.prosrc=updated
      AND jsonb_build_array(p.proowner,p.proacl,p.proconfig,p.prosecdef)=attrs
  ) THEN
    RAISE EXCEPTION 'multi_day_final_name_metadata_changed';
  END IF;
END $patch$;
COMMIT;
