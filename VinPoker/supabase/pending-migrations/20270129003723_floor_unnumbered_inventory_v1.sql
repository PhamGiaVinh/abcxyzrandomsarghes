-- HOLD. Requires Floor 049. Retain the session and never infer a physical number.
-- Deploy the matching inventory client before promotion. No table writes.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $patch$
DECLARE
 target regprocedure := 'public.get_floor_tournament_table_inventory_v1(uuid)'::regprocedure;
 original text;
 updated text;
BEGIN
 SELECT prosrc INTO STRICT original FROM pg_proc
 WHERE oid=target AND prosecdef AND provolatile='s' AND proowner='postgres'::regrole;
 IF encode(sha256(convert_to(replace(original,chr(13),''),'UTF8')),'hex') <> '5abf1f6844320b126561a980254499dadc41c4af983de119cd54b08b0ad7e5a6' THEN
   RAISE EXCEPTION 'floor_inventory_parent_drift';
 END IF;
 updated := replace(original,$old$WHEN current_session.id IS NOT NULL AND current_table.id IS NULL THEN 'repair_required'$old$,$new$WHEN current_session.id IS NOT NULL AND (current_table.id IS NULL OR gt.table_number IS NULL) THEN 'repair_required'$new$);
 EXECUTE replace(pg_get_functiondef(target),original,updated);
 IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid=target
   AND encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')='d59ce5c37a41bc116328cb5d4203ae05cbb2349ee804c646bdef75517cce9df9') THEN
   RAISE EXCEPTION 'floor_inventory_patch_drift';
 END IF;
END $patch$;
COMMIT;
