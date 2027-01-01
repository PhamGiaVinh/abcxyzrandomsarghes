-- CLI scaffold:20261201124114; reserved forward382 after observed381.
-- Recheck current authority after the receipt lock before replaying a saved bust receipt.
-- Preserve the exact existing writer apart from this authorization guard.
-- ROLLBACK: only at normalized definition hashbc1e7fa56b7d7f24dc02be506986189f,
-- remove the exact inserted guard below and require restored hash600302fcabe7dbc237ccd585e8b6b6ce.
-- Rollback reopens the revoked-receipt gap and needs explicit controlled owner GO.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $patch$
DECLARE
 target regprocedure:=to_regprocedure('public.floor_bust_player_v3(uuid,bigint,bigint,integer,uuid,text)');
 before_row record;after_row record;definition text;definition_hash text;expected_source text;
 needle constant text:='  SELECT * INTO v_receipt';
 authority_guard constant text:=E'  -- Current authority also gates replay of a saved receipt.\n  IF NOT EXISTS (\n    SELECT 1 FROM public.tournaments authority_tour\n    WHERE authority_tour.id = v_tournament_id AND authority_tour.deleted_at IS NULL\n      AND floor_private.floor_table_v3_actor_is_tournament_operator(v_actor, authority_tour.club_id)\n  ) THEN\n    RETURN pg_catalog.jsonb_build_object(''ok'', false, ''error'', ''actor_not_allowed'');\n  END IF;\n';
BEGIN
 IF current_user<>'postgres' OR target IS NULL THEN
  RAISE EXCEPTION 'floor382_missing_writer_or_wrong_operator';
 END IF;
 SELECT * INTO STRICT before_row FROM pg_proc WHERE oid=target;
 IF before_row.proowner<>'postgres'::regrole
  OR before_row.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[]
  OR ARRAY(SELECT value::text FROM unnest(before_row.proacl) value ORDER BY value::text)
    IS DISTINCT FROM ARRAY['authenticated=X/postgres','postgres=X/postgres']::text[]
 THEN RAISE EXCEPTION 'floor382_owner_acl_or_config_drift';END IF;
 definition:=pg_get_functiondef(target);
 definition_hash:=md5(replace(definition,chr(13),''));
 IF definition_hash='bc1e7fa56b7d7f24dc02be506986189f' THEN RETURN;END IF;
 IF definition_hash<>'600302fcabe7dbc237ccd585e8b6b6ce'
  OR length(definition)-length(replace(definition,needle,''))<>length(needle)
 THEN RAISE EXCEPTION 'floor382_writer_definition_drift';END IF;
 expected_source:=replace(before_row.prosrc,needle,authority_guard||needle);
 -- Leave every byte of the existing body, including its historical CRLFs, intact.
 EXECUTE replace(definition,needle,authority_guard||needle);
 SELECT * INTO STRICT after_row FROM pg_proc WHERE oid=target;
 IF after_row.prosrc IS DISTINCT FROM expected_source
  OR (to_jsonb(after_row)-'prosrc') IS DISTINCT FROM (to_jsonb(before_row)-'prosrc')
  OR md5(replace(pg_get_functiondef(target),chr(13),''))<>'bc1e7fa56b7d7f24dc02be506986189f'
 THEN RAISE EXCEPTION 'floor382_unexpected_writer_change';END IF;
END $patch$;
COMMIT;
