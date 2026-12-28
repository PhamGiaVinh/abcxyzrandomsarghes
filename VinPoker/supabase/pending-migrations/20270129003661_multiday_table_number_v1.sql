-- HOLD. Requires roster 20270128000294. Quiesce D2 planning and apply before migration or recovery.
-- Block only unnumbered or non-positive physical tables. No seat writes.
-- Recovery: recovery/20270129003661_multiday_table_number_v1.rollback.sql
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
DO $patch$
DECLARE
  target regprocedure := 'public.multi_day_final_roster_v1(uuid)'::regprocedure;
  original text;
  updated text;
  attrs jsonb;
BEGIN
  SELECT p.prosrc, jsonb_build_array(p.proowner,p.proacl,p.proconfig,p.prosecdef)
    INTO STRICT original, attrs FROM pg_proc p
    WHERE p.oid=target AND p.prosecdef AND p.provolatile='s' AND NOT has_function_privilege('anon',target,'EXECUTE')
      AND p.proconfig=ARRAY['search_path=""'] AND p.prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql') AND p.proowner='postgres'::regrole;
  updated := replace(original,chr(13),'');
  IF current_user <> 'postgres' OR
     encode(sha256(convert_to(updated,'UTF8')),'hex') <> 'a20ae7d67f4378e91092963786a5a8a5309c9d1d5552a9a8a124c93c5f8ef8be' THEN
    RAISE EXCEPTION 'multi_day_table_number_parent_drift';
  END IF;
  updated := replace(updated,replace($old$'tableNumber',gt.table_number,$old$,chr(13),''),replace($new$'tableNumber',CASE WHEN gt.table_number>0 THEN gt.table_number END,$new$,chr(13),''));
  updated := replace(updated,replace($old$WHEN tt.status IS DISTINCT FROM 'active' OR gt.id IS NULL OR gt.club_id IS DISTINCT FROM rules.club_id OR$old$,chr(13),''),replace($new$WHEN tt.status IS DISTINCT FROM 'active' OR gt.id IS NULL OR gt.club_id IS DISTINCT FROM rules.club_id OR
      gt.table_number IS NULL OR gt.table_number<1 OR$new$,chr(13),''));
  IF encode(sha256(convert_to(updated,'UTF8')),'hex') <> 'f622370b125e8e4bb5b1db04fecb7dd851531e7fb3080721ad8f6d6f40f738c3' THEN
    RAISE EXCEPTION 'multi_day_table_number_patch_drift';
  END IF;
  EXECUTE replace(pg_get_functiondef(target),original,updated);
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p WHERE p.oid=target AND p.prosrc=updated
      AND jsonb_build_array(p.proowner,p.proacl,p.proconfig,p.prosecdef)=attrs
  ) THEN
    RAISE EXCEPTION 'multi_day_table_number_metadata_changed';
  END IF;
END $patch$;
COMMIT;
