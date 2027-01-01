-- CLI scaffold 20261211035837. Source-only: full original212 and213 required.
-- Restrictive forward authority/release guards before replay and after source-row waits.
-- Preserve bag/roster/stack/history and canonical release/close algorithms.
-- Recovery: hold the release RPC/consumer and retain restrictive guards and bagging freeze;
-- any removal of these guards or bagged constraints requires separate forward review.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $patch$
DECLARE
 target regprocedure:=to_regprocedure('public.release_bagged_flight_table_v1(uuid,uuid,bigint,text,integer,uuid)');
 before_row record;after_row record;dependency record;d text;h text;expected_source text;
 pins constant jsonb:='[{"acl":["postgres=X/postgres"],"hash":"dd854c41379c00e865ba5d0bd7371144","owner":"postgres","config":["search_path=\"\""],"signature":"private.multi_day_after_end_roster_guard_v1()"},{"acl":["postgres=X/postgres","authenticated=X/postgres"],"hash":"1fdcf509235a612c85ad3dfcff4c68e8","owner":"postgres","config":["search_path=\"\""],"signature":"public.close_tournament_table_v3(uuid,bigint,uuid)"},{"acl":["postgres=X/postgres","authenticated=X/postgres"],"hash":"1d9295e2da7c50daddfea9552e297a7e","owner":"postgres","config":["search_path=\"\""],"signature":"public.close_tournament_table_v4(uuid,bigint,uuid)"},{"acl":["postgres=X/postgres"],"hash":"1eb5c322975f7c8b1ab836c4e0a6b579","owner":"postgres","config":["search_path=\"\""],"signature":"floor_private.floor_table_v3_lock_receipt(uuid,text,uuid)"},{"acl":["postgres=X/postgres"],"hash":"b36883a4b7e4249af756400c2849cffc","owner":"postgres","config":["search_path=\"\""],"signature":"floor_private.floor_table_v3_existing_receipt(uuid,text,uuid)"},{"acl":["postgres=X/postgres"],"hash":"908e103b6531f09540f4edb5d09e35ee","owner":"postgres","config":["search_path=\"\""],"signature":"floor_private.floor_table_v3_save_receipt(uuid,text,uuid,text,jsonb)"},{"acl":["postgres=X/postgres"],"hash":"31191a2691e30698d1e3c0126b223421","owner":"postgres","config":["search_path=\"\""],"signature":"floor_private.floor_table_v3_actor_is_tournament_operator(uuid,uuid)"},{"acl":["postgres=X/postgres"],"hash":"3690b2bb282936e44aba55d94203d83c","owner":"postgres","config":["search_path=\"\""],"signature":"floor_private.floor_table_v3_has_active_hand(uuid,uuid,uuid)"},{"acl":["postgres=X/postgres","authenticated=X/postgres"],"hash":"9c890899a3ac1d809892d9cb0dcf3ac6","owner":"postgres","config":["search_path=\"\""],"signature":"public.get_bagged_flight_tables_v1(uuid)"}]'::jsonb;
 seam0 constant text:=' SELECT * INTO v_prior FROM floor_private.floor_table_v3_existing_receipt(v_actor,''release_bagged_flight_table_v1'',p_request_id);';
 seam1 constant text:=' SELECT count(*),sum(r.tracked_stack) INTO v_count,v_total';
 guard0 constant text:=' -- Current authority and release gate after receipt lock before replay.
 IF NOT EXISTS (
  SELECT 1 FROM public.tournament_tables authority_table
  JOIN public.tournaments authority_tour ON authority_tour.id=authority_table.tournament_id
  WHERE authority_table.id=p_tournament_table_id AND authority_tour.deleted_at IS NULL
   AND authority_tour.phase=''flight''
   AND floor_private.floor_table_v3_actor_is_tournament_operator(v_actor,authority_tour.club_id)
 ) THEN RAISE EXCEPTION ''bagged_release_actor_or_scope_denied'' USING ERRCODE=''42501'';END IF;
 IF NOT EXISTS (
  SELECT 1 FROM public.tournament_tables authority_table
  JOIN public.tournaments authority_tour ON authority_tour.id=authority_table.tournament_id
  JOIN public.multi_day_package_release_v1 authority_gate ON authority_gate.id
   AND authority_gate.enabled AND authority_tour.club_id=ANY(authority_gate.allowed_club_ids)
  WHERE authority_table.id=p_tournament_table_id
 ) THEN RAISE EXCEPTION ''multi_day_package_release_off'' USING ERRCODE=''42501'';END IF;
';
 guard1 constant text:=' -- Current authority and release gate after business-row locks.
 IF NOT EXISTS (
  SELECT 1 FROM public.tournament_tables authority_table
  JOIN public.tournaments authority_tour ON authority_tour.id=authority_table.tournament_id
  WHERE authority_table.id=p_tournament_table_id AND authority_tour.deleted_at IS NULL
   AND authority_tour.phase=''flight''
   AND floor_private.floor_table_v3_actor_is_tournament_operator(v_actor,authority_tour.club_id)
 ) THEN RAISE EXCEPTION ''bagged_release_actor_or_scope_denied'' USING ERRCODE=''42501'';END IF;
 IF NOT EXISTS (
  SELECT 1 FROM public.tournament_tables authority_table
  JOIN public.tournaments authority_tour ON authority_tour.id=authority_table.tournament_id
  JOIN public.multi_day_package_release_v1 authority_gate ON authority_gate.id
   AND authority_gate.enabled AND authority_tour.club_id=ANY(authority_gate.allowed_club_ids)
  WHERE authority_table.id=p_tournament_table_id
 ) THEN RAISE EXCEPTION ''multi_day_package_release_off'' USING ERRCODE=''42501'';END IF;
';
BEGIN
 IF current_user<>'postgres'OR target IS NULL THEN RAISE EXCEPTION 'bagged_authority_missing_writer_or_wrong_operator';END IF;
 FOR dependency IN SELECT * FROM jsonb_to_recordset(pins)AS x(signature text,hash text,owner text,acl text[],config text[]) LOOP
  IF to_regprocedure(dependency.signature)IS NULL OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure(dependency.signature)AND p.proowner=dependency.owner::regrole AND p.proacl::text[]=dependency.acl AND p.proconfig IS NOT DISTINCT FROM dependency.config AND md5(replace(pg_get_functiondef(p.oid),chr(13),''))=dependency.hash)THEN RAISE EXCEPTION 'bagged_authority_dependency_drift';END IF;
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM pg_class c WHERE c.oid=to_regclass('floor_private.bagged_flight_release_permits_v1')AND c.relowner='postgres'::regrole AND c.relrowsecurity)OR has_table_privilege('authenticated','floor_private.bagged_flight_release_permits_v1','INSERT,UPDATE,DELETE')OR has_table_privilege('anon','floor_private.bagged_flight_release_permits_v1','INSERT,UPDATE,DELETE')OR has_table_privilege('service_role','floor_private.bagged_flight_release_permits_v1','INSERT,UPDATE,DELETE')THEN RAISE EXCEPTION 'bagged_authority_permit_storage_drift';END IF;
 SELECT * INTO STRICT before_row FROM pg_proc WHERE oid=target;
 IF before_row.proowner<>'postgres'::regrole OR before_row.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[]OR ARRAY(SELECT v::text FROM unnest(before_row.proacl)v ORDER BY v::text)IS DISTINCT FROM ARRAY['authenticated=X/postgres','postgres=X/postgres']::text[]OR(SELECT count(*)FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE ns.nspname='public'AND p.proname='release_bagged_flight_table_v1')<>1 THEN RAISE EXCEPTION 'bagged_authority_metadata_drift';END IF;
 d:=pg_get_functiondef(target);h:=md5(replace(d,chr(13),''));
 IF h='0afd2a3ebb2d2e85788e6e6f458f5902'THEN RETURN;END IF;
 IF h<>'2def3d435c90a7567a9bf3a9ba5660ca'OR cardinality(string_to_array(d,seam0))<>2 OR cardinality(string_to_array(d,seam1))<>2 THEN RAISE EXCEPTION 'bagged_authority_definition_drift';END IF;
 expected_source:=replace(replace(before_row.prosrc,seam0,guard0||seam0),seam1,guard1||seam1);
 EXECUTE replace(replace(d,seam0,guard0||seam0),seam1,guard1||seam1);
 SELECT * INTO STRICT after_row FROM pg_proc WHERE oid=target;
 IF after_row.prosrc IS DISTINCT FROM expected_source OR(to_jsonb(after_row)-'prosrc')IS DISTINCT FROM(to_jsonb(before_row)-'prosrc')OR md5(replace(pg_get_functiondef(target),chr(13),''))<>'0afd2a3ebb2d2e85788e6e6f458f5902'THEN RAISE EXCEPTION 'bagged_authority_unexpected_change';END IF;
END $patch$;
COMMIT;
