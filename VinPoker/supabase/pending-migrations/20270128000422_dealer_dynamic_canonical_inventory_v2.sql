-- SOURCE ONLY / CRITICAL. CLI scaffold20261209135753; forward422 after reserved421.
-- Supersedes only the colliding unpromoted dealer374 candidate, preserved byte-exact
-- in migration-archive/never-apply/dealer-dynamic374. Canonical374 is wage attribution.
-- Same guarded SQL and advisory key; no data/history/receipt repair or auto-adoption.
-- Requires exact canonical17+46 inventory and dynamic function preimage.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
DO $patch$
DECLARE
  target regprocedure := to_regprocedure('public.calculate_dynamic_swing_duration(uuid,text)');
  definition text;
  old_source text;
  expected_source text;
  metadata_before jsonb;
  metadata_after jsonb;
  source_after text;
  declaration_needle text := '  v_active_tables INT;';
  declaration_replacement text := E'  v_active_tables INT;\n  v_inventory_unverified boolean;';
  count_needle text := E'  SELECT COUNT(*) INTO v_active_tables\n  FROM game_tables\n  WHERE club_id = p_club_id AND status = ''active'';';
  count_replacement text := $replacement$  SELECT pg_catalog.count(*) FILTER (WHERE i.availability_status='in_use'),
    COALESCE(pg_catalog.bool_or(i.availability_status='repair_required'
      OR (i.table_session_id IS NOT NULL AND i.availability_status IS DISTINCT FROM 'in_use')),false)
  INTO v_active_tables,v_inventory_unverified
  FROM floor_private.club_operational_inventory(p_club_id) i;
  IF v_inventory_unverified THEN
    RAISE EXCEPTION 'dealer_dynamic_inventory_unverified';
  END IF;$replacement$;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(280374,
    pg_catalog.hashtext('public.calculate_dynamic_swing_duration(uuid,text)'));
  IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_roles r ON r.oid=p.proowner
    WHERE p.oid=target AND r.rolname='postgres' AND p.prosecdef AND p.provolatile='s'
      AND p.proconfig IS NULL AND md5(replace(p.prosrc,chr(13),''))='ba978280c85a8fb0b48db3ee91a5cb5a') THEN
    RAISE EXCEPTION 'dealer_dynamic_inventory_precondition_drift';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_roles r ON r.oid=p.proowner
    WHERE p.oid=to_regprocedure('floor_private.club_operational_inventory(uuid)')
      AND r.rolname='postgres' AND NOT p.prosecdef AND p.provolatile='s'
      AND p.proconfig=ARRAY['search_path=""']::text[]
      AND md5(replace(p.prosrc,chr(13),''))='5661b1a9deeae1cbfd2c3d8b1d1621eb') THEN
    RAISE EXCEPTION 'dealer_dynamic_inventory_dependency_drift';
  END IF;
  SELECT replace(pg_catalog.pg_get_functiondef(p.oid),chr(13),''),
    replace(p.prosrc,chr(13),''),to_jsonb(p)-'prosrc'
  INTO definition,old_source,metadata_before FROM pg_catalog.pg_proc p WHERE p.oid=target;
  IF (length(old_source)-length(replace(old_source,declaration_needle,'')))/length(declaration_needle)<>1
    OR (length(old_source)-length(replace(old_source,count_needle,'')))/length(count_needle)<>1 THEN
    RAISE EXCEPTION 'dealer_dynamic_inventory_patch_not_unique';
  END IF;
  expected_source:=replace(replace(old_source,declaration_needle,declaration_replacement),count_needle,count_replacement);
  EXECUTE replace(replace(definition,declaration_needle,declaration_replacement),count_needle,count_replacement);
  SELECT to_jsonb(p)-'prosrc',replace(p.prosrc,chr(13),'') INTO metadata_after,source_after
    FROM pg_catalog.pg_proc p WHERE p.oid=target;
  IF metadata_after IS DISTINCT FROM metadata_before OR source_after IS DISTINCT FROM expected_source THEN
    RAISE EXCEPTION 'dealer_dynamic_inventory_postcondition_drift';
  END IF;
END;
$patch$;
COMMIT;
