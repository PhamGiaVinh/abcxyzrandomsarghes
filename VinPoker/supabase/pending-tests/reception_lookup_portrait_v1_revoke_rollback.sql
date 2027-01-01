-- Fail closed endpoint recovery; preserve all profiles, photos and historical versions.
BEGIN;
DO $$ BEGIN
 IF current_user<>'postgres' OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.lookup_reception_members_v1(uuid,text)') AND md5(prosrc)='a4bbbafdb32301a8a212d52bc71d0885' AND proowner='postgres'::regrole AND prosecdef) THEN RAISE EXCEPTION 'lookup_portrait_recovery_source_mismatch';END IF;
END $$;
REVOKE ALL ON FUNCTION public.lookup_reception_members_v1(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
