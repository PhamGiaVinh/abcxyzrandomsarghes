-- LOCAL CANDIDATE after424. Advertise the explicit official-results step.
-- A legacy backend without this state keeps its existing close/read behavior.
BEGIN;
SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='30s';
DO $patch$
DECLARE target oid:='floor_private.felt_tournament_close_blockers_v1(uuid)'::regprocedure;
 definition text;expected text;before_metadata jsonb;after_metadata jsonb;
 anchor text:=$old$      IF COALESCE(state->>'status','') NOT IN ('disabled','empty','preserved','ready_to_finalize') THEN$old$;
 replacement text:=$new$      IF state->>'status'='ready_to_finalize' THEN
        v_blockers:=v_blockers||jsonb_build_array('official_results_finalization_required');
      ELSIF COALESCE(state->>'status','') NOT IN ('disabled','empty','preserved','ready_to_finalize') THEN$new$;
BEGIN
 definition:=replace(pg_get_functiondef(target),chr(13),'');
 IF current_user<>'postgres' OR md5(definition)<>'b666915de24b56fc23d3369cccb3fddb'
 OR md5(replace(pg_get_functiondef('public.finalize_tournament_results_v1(jsonb)'::regprocedure),chr(13),''))<>'2ee954e28fd893f0595c997e5cd82041'
 OR md5(replace(pg_get_functiondef('public.get_tournament_results_finalization_receipt_v1(jsonb)'::regprocedure),chr(13),''))<>'179ba359125f4e22ae6ef42ae633ce7e'
 OR NOT has_function_privilege('authenticated','public.finalize_tournament_results_v1(jsonb)','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.get_tournament_results_finalization_receipt_v1(jsonb)','EXECUTE')
 OR EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20270128000425')
 THEN RAISE EXCEPTION 'results425_dependency_or_catalog_drift';END IF;
 IF array_length(string_to_array(definition,anchor),1)<>2 THEN RAISE EXCEPTION 'results425_anchor_drift';END IF;
 SELECT jsonb_build_object('owner',proowner,'definer',prosecdef,'config',proconfig,'acl',proacl,
  'args',proargtypes,'result',prorettype,'defaults',pronargdefaults,'volatility',provolatile)
 INTO STRICT before_metadata FROM pg_proc WHERE oid=target;
 expected:=replace(definition,anchor,replacement);EXECUTE expected;
 SELECT jsonb_build_object('owner',proowner,'definer',prosecdef,'config',proconfig,'acl',proacl,
  'args',proargtypes,'result',prorettype,'defaults',pronargdefaults,'volatility',provolatile)
 INTO STRICT after_metadata FROM pg_proc WHERE oid=target;
 IF replace(pg_get_functiondef(target),chr(13),'')<>expected OR after_metadata IS DISTINCT FROM before_metadata
 THEN RAISE EXCEPTION 'results425_metadata_or_definition_drift';END IF;
END $patch$;
COMMIT;
