-- Exact mixed-capture Floor read ancestors before unchanged62/380.
-- Existing private participation/display helpers already match required originals.
-- Install ONLY missing original31 public wrapper and original32 v5 display expression.
-- Whole31/32 seat/entry/chip/writer/TV paths are not replayed or claimed applied.
-- Fresh seven-function owner/ACL/definition/overload guard; no row/history writes.
-- Record actual20261211031043 only, never aliases31/32. Recovery hold v6 consumer,
-- retain restrictive additive reads pending reviewed forward recovery; never repair seats.
BEGIN;
SET LOCAL search_path=pg_catalog,public;SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='30s';
DO $captured_roster_parents$ DECLARE expected record;actual record;BEGIN
 IF current_user<>'postgres'OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'AND p.proname IN('get_tournament_participation_v1','get_floor_tournament_table_roster_v6'))THEN RAISE EXCEPTION 'captured_floor_roster_read_parent_drift' USING ERRCODE='55000';END IF;
 FOR expected IN SELECT*FROM(VALUES ('floor_private.floor_table_v3_actor_is_tournament_operator(uuid,uuid)','31191a2691e30698d1e3c0126b223421','{postgres=X/postgres}','floor_private','floor_table_v3_actor_is_tournament_operator'),('floor_private.tournament_entry_display_v1(uuid,uuid,uuid,integer)','b7f94cbd3c2df431d317d6ba8180edbf','{postgres=X/postgres}','floor_private','tournament_entry_display_v1'),('floor_private.tournament_participation_v1(uuid)','3ec6dd6e4db2e8f75602d2c62a925910','{postgres=X/postgres}','floor_private','tournament_participation_v1'),('get_floor_tournament_table_roster_v5(uuid)','abbff9643d5d2a9a600e4d7726e6fb6c','{postgres=X/postgres,authenticated=X/postgres}','public','get_floor_tournament_table_roster_v5'),('is_club_cashier(uuid,uuid)','7e84bab5c7fbf01cf80bb3e0b8f17ef6','{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}','public','is_club_cashier'),('is_club_floor(uuid,uuid)','28967d0f86ef7c2ed5c583884a67214c','{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}','public','is_club_floor'),('is_club_tracker(uuid,uuid)','754a878cd17019d6cb0b27aad6a10e84','{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}','public','is_club_tracker'))e(signature,full_md5,acl,namespace,name)LOOP
 IF(SELECT count(*)FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=expected.namespace AND p.proname=expected.name)<>1 THEN RAISE EXCEPTION 'captured_floor_roster_read_parent_drift' USING ERRCODE='55000';END IF;
 SELECT pg_get_functiondef(oid)AS definition,pg_get_userbyid(proowner)AS owner,proacl::text AS acl INTO actual FROM pg_proc WHERE oid=to_regprocedure(expected.signature);
 IF NOT FOUND OR actual.owner<>'postgres'OR actual.acl IS DISTINCT FROM expected.acl OR md5(actual.definition)IS DISTINCT FROM expected.full_md5 THEN RAISE EXCEPTION 'captured_floor_roster_read_parent_drift' USING ERRCODE='55000';END IF;
 END LOOP;END $captured_roster_parents$;
-- BEGIN EXACT FLOOR READ INSTALLER
CREATE OR REPLACE FUNCTION public.get_tournament_participation_v1(p_tournament_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid(); c uuid;
BEGIN
 SELECT club_id INTO c FROM public.tournaments WHERE id=p_tournament_id AND deleted_at IS NULL;
 IF a IS NULL OR c IS NULL OR NOT (public.is_club_floor(a,c) OR public.is_club_tracker(a,c) OR public.is_club_cashier(a,c)) THEN
  RAISE EXCEPTION 'actor_not_authorized' USING ERRCODE='42501';
 END IF;
 RETURN floor_private.tournament_participation_v1(p_tournament_id);
END $$;
REVOKE ALL ON FUNCTION public.get_tournament_participation_v1(uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.get_tournament_participation_v1(uuid) TO authenticated;
DO $read_patch$DECLARE d text;BEGIN SELECT pg_get_functiondef('public.get_floor_tournament_table_roster_v5(uuid)'::regprocedure)INTO d;IF cardinality(string_to_array(d,'COALESCE(NULLIF(p.display_name, ''''), NULLIF(s.player_name, ''''), s.player_id::text)'))<>2 THEN RAISE EXCEPTION 'roster_display_seam_drift';END IF;EXECUTE replace(d,'COALESCE(NULLIF(p.display_name, ''''), NULLIF(s.player_name, ''''), s.player_id::text)','COALESCE(NULLIF(p.display_name, ''''), NULLIF(s.player_name, ''''), floor_private.tournament_entry_display_v1(s.entry_id,s.player_id,s.tournament_id,s.entry_number)->>''player_name'', s.player_id::text)');ASSERT md5(replace(pg_get_functiondef('public.get_floor_tournament_table_roster_v5(uuid)'::regprocedure),chr(13),''))='4849ae19f6f74aadbde26ba4e86c2e8b';END $read_patch$;
-- END EXACT FLOOR READ INSTALLER
COMMIT;
