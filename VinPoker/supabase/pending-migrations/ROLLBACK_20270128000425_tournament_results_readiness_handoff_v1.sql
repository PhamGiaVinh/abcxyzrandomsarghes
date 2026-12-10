-- REVIEWED SCOPE REQUIRED. Revert readiness state before the424 API revoke.
-- Keep official places, reviews, receipts, payments and closed reports intact.
BEGIN;
SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='30s';
DO $patch$
DECLARE target oid:='floor_private.felt_tournament_close_blockers_v1(uuid)'::regprocedure;
 definition text;expected text;before_metadata jsonb;after_metadata jsonb;
 anchor text:=$new$      IF state->>'status'='ready_to_finalize' THEN
        v_blockers:=v_blockers||jsonb_build_array('official_results_finalization_required');
      ELSIF COALESCE(state->>'status','') NOT IN ('disabled','empty','preserved','ready_to_finalize') THEN$new$;
 replacement text:=$old$      IF COALESCE(state->>'status','') NOT IN ('disabled','empty','preserved','ready_to_finalize') THEN$old$;
BEGIN
 definition:=replace(pg_get_functiondef(target),chr(13),'');
 IF current_user<>'postgres' OR array_length(string_to_array(definition,anchor),1)<>2
 THEN RAISE EXCEPTION 'results425_revoke_definition_drift';END IF;
 expected:=replace(definition,anchor,replacement);
 IF md5(expected)<>'b666915de24b56fc23d3369cccb3fddb' THEN RAISE EXCEPTION 'results425_revoke_predecessor_drift';END IF;
 SELECT jsonb_build_object('owner',proowner,'definer',prosecdef,'config',proconfig,'acl',proacl,
  'args',proargtypes,'result',prorettype,'defaults',pronargdefaults,'volatility',provolatile)
 INTO STRICT before_metadata FROM pg_proc WHERE oid=target;
 EXECUTE expected;
 SELECT jsonb_build_object('owner',proowner,'definer',prosecdef,'config',proconfig,'acl',proacl,
  'args',proargtypes,'result',prorettype,'defaults',pronargdefaults,'volatility',provolatile)
 INTO STRICT after_metadata FROM pg_proc WHERE oid=target;
 IF replace(pg_get_functiondef(target),chr(13),'')<>expected OR after_metadata IS DISTINCT FROM before_metadata
 THEN RAISE EXCEPTION 'results425_revoke_metadata_drift';END IF;
END $patch$;
COMMIT;
