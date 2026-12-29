-- HOLD. Requires 20270121003657. Quiesce Final seating for apply and recovery.
-- New seats only. No backfill or reversal of committed chip counts.
-- Recovery: recovery/20270129003711_final_seating_chip_projection_v1.rollback.sql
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
     encode(sha256(convert_to(updated,'UTF8')),'hex') <> '6abb73128d0bb894dad54402496aef57cde54c12f6810a64bcd4cc6e78288a4e' THEN
    RAISE EXCEPTION 'multi_day_final_chip_parent_drift';
  END IF;
  updated := replace(updated,replace($from$ INSERT INTO public.seat_draw_receipts(id,tournament_id,entry_id,player_id,display_name,$from$,chr(13),''),replace($to$ -- A conflicting count must abort the draw. Never overwrite a live stack.
 INSERT INTO public.tournament_chip_counts(tournament_id,player_id,entry_number,chip_count,updated_at)
 VALUES(v_final.id,p_player_id,1,v_stack::integer,now());
 INSERT INTO public.seat_draw_receipts(id,tournament_id,entry_id,player_id,display_name,$to$,chr(13),''));
  IF encode(sha256(convert_to(updated,'UTF8')),'hex') <> '25259bd4a954d2e76d041fc25b8b858265ce943071bddf6cc789143debf52fdd' THEN
    RAISE EXCEPTION 'multi_day_final_chip_patch_drift';
  END IF;
  EXECUTE replace(pg_get_functiondef(target),original,updated);
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p WHERE p.oid=target AND p.prosrc=updated
      AND jsonb_build_array(p.proowner,p.proacl,p.proconfig,p.prosecdef)=attrs
  ) THEN
    RAISE EXCEPTION 'multi_day_final_chip_metadata_changed';
  END IF;
END $patch$;
COMMIT;
