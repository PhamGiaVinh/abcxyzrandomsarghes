-- CLI scaffold 20261211034052. Source-only; exact original345 and protected382 required.
-- Recheck current authority before receipt replay and after business locks.
-- No seat/chip/entry/payout algorithm, receipt fingerprint or existing history changes.
-- Recovery: hold this RPC/front-end consumer and retain these restrictive guards;
-- removing authority checks requires a separately reviewed forward recovery.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $patch$
DECLARE
 target regprocedure:=to_regprocedure('public.floor_operator_bust_seat_v1(uuid,uuid,uuid,uuid,uuid,integer,uuid,bigint,uuid,text)');
 before_row record; after_row record; dependency record; d text; expected_source text; h text;
 pins constant jsonb:='[{"signature":"public.get_floor_tournament_table_roster_v6(uuid)","hash":"3ec34514fd331fb6211629007c5af483","owner":"postgres","acl":["postgres=X/postgres","authenticated=X/postgres"],"config":["search_path=\"\"","jit=off"]},{"signature":"public.floor_bust_player_v3(uuid,bigint,bigint,integer,uuid,text)","hash":"bc1e7fa56b7d7f24dc02be506986189f","owner":"postgres","acl":["postgres=X/postgres","authenticated=X/postgres"],"config":["search_path=\"\""]},{"signature":"floor_private.floor_table_v3_lock_receipt(uuid,text,uuid)","hash":"1eb5c322975f7c8b1ab836c4e0a6b579","owner":"postgres","acl":["postgres=X/postgres"],"config":["search_path=\"\""]},{"signature":"floor_private.floor_table_v3_existing_receipt(uuid,text,uuid)","hash":"b36883a4b7e4249af756400c2849cffc","owner":"postgres","acl":["postgres=X/postgres"],"config":["search_path=\"\""]},{"signature":"floor_private.floor_table_v3_save_receipt(uuid,text,uuid,text,jsonb)","hash":"908e103b6531f09540f4edb5d09e35ee","owner":"postgres","acl":["postgres=X/postgres"],"config":["search_path=\"\""]},{"signature":"floor_private.floor_table_v3_actor_is_tournament_operator(uuid,uuid)","hash":"31191a2691e30698d1e3c0126b223421","owner":"postgres","acl":["postgres=X/postgres"],"config":["search_path=\"\""]},{"signature":"floor_private.floor_table_v3_has_active_hand(uuid,uuid,uuid)","hash":"3690b2bb282936e44aba55d94203d83c","owner":"postgres","acl":["postgres=X/postgres"],"config":["search_path=\"\""]}]'::jsonb;
 seam0 constant text:=' SELECT * INTO receipt FROM floor_private.floor_table_v3_existing_receipt(actor,''floor_operator_bust_seat_v1'',p_request_id);';
 seam1 constant text:=' linked:=entry.id IS NOT NULL AND entry.tournament_id=tour.id AND entry.player_id=seat.player_id';
 guard0 constant text:=' -- Current authority gates saved receipts after both receipt locks.
 IF NOT EXISTS (
  SELECT 1 FROM public.tournaments authority_tour
  WHERE authority_tour.id=p_tournament_id AND authority_tour.deleted_at IS NULL
   AND floor_private.floor_table_v3_actor_is_tournament_operator(actor,authority_tour.club_id)
 ) THEN
  RETURN jsonb_build_object(''ok'',false,''error'',''actor_not_allowed'');
 END IF;
';
 guard1 constant text:=' -- Current authority gates writes after business-row locks.
 IF NOT EXISTS (
  SELECT 1 FROM public.tournaments authority_tour
  WHERE authority_tour.id=p_tournament_id AND authority_tour.deleted_at IS NULL
   AND floor_private.floor_table_v3_actor_is_tournament_operator(actor,authority_tour.club_id)
 ) THEN
  RETURN jsonb_build_object(''ok'',false,''error'',''actor_not_allowed'');
 END IF;
';
BEGIN
 IF current_user<>'postgres' OR target IS NULL THEN RAISE EXCEPTION 'floor_fast_authority_missing_writer_or_wrong_operator';END IF;
 FOR dependency IN SELECT * FROM jsonb_to_recordset(pins) AS x(signature text,hash text,owner text,acl text[],config text[]) LOOP
  IF to_regprocedure(dependency.signature) IS NULL OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure(dependency.signature) AND p.proowner=dependency.owner::regrole AND p.proacl::text[]=dependency.acl AND p.proconfig IS NOT DISTINCT FROM dependency.config AND md5(replace(pg_get_functiondef(p.oid),chr(13),''))=dependency.hash)
   THEN RAISE EXCEPTION 'floor_fast_authority_dependency_drift';END IF;
 END LOOP;
 SELECT * INTO STRICT before_row FROM pg_proc WHERE oid=target;
 IF before_row.proowner<>'postgres'::regrole OR before_row.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR ARRAY(SELECT v::text FROM unnest(before_row.proacl)v ORDER BY v::text) IS DISTINCT FROM ARRAY['authenticated=X/postgres','postgres=X/postgres']::text[] OR (SELECT count(*)FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE ns.nspname='public'AND p.proname='floor_operator_bust_seat_v1')<>1 THEN RAISE EXCEPTION 'floor_fast_authority_metadata_drift';END IF;
 d:=pg_get_functiondef(target);h:=md5(replace(d,chr(13),''));
 IF h='89e005bbacf0fed080dfba623b2556f2'THEN RETURN;END IF;
 IF h<>'4a85de9b27be3a9e3cd1fd6434933692' OR cardinality(string_to_array(d,seam0))<>2 OR cardinality(string_to_array(d,seam1))<>2 THEN RAISE EXCEPTION 'floor_fast_authority_definition_drift';END IF;
 expected_source:=replace(replace(before_row.prosrc,seam0,guard0||seam0),seam1,guard1||seam1);
 EXECUTE replace(replace(d,seam0,guard0||seam0),seam1,guard1||seam1);
 SELECT * INTO STRICT after_row FROM pg_proc WHERE oid=target;
 IF after_row.prosrc IS DISTINCT FROM expected_source OR (to_jsonb(after_row)-'prosrc') IS DISTINCT FROM (to_jsonb(before_row)-'prosrc') OR md5(replace(pg_get_functiondef(target),chr(13),''))<>'89e005bbacf0fed080dfba623b2556f2' THEN RAISE EXCEPTION 'floor_fast_authority_unexpected_change';END IF;
END $patch$;
COMMIT;
