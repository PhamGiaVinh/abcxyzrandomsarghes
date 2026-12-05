-- Owned TEST qualification only until an exact production recovery is approved.
-- Revoke the scoped history reader; retain all member and immutable history data.
BEGIN;
DO $$ BEGIN
 IF current_user<>'postgres' OR NOT EXISTS(
  SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.list_reception_profile_history_v1(uuid,uuid,timestamptz,uuid)')
   AND pg_get_userbyid(p.proowner)='postgres' AND p.prosecdef
   AND md5(replace(p.prosrc,E'\r\n',E'\n'))='550ed4e46e572cb0fdb52ee2b1176767'
 ) THEN RAISE EXCEPTION 'reception_profile_history_recovery_source_mismatch';END IF;
END $$;
REVOKE ALL ON FUNCTION public.list_reception_profile_history_v1(uuid,uuid,timestamptz,uuid) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
