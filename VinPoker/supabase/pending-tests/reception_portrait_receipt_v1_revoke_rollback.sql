-- Read-only endpoint recovery; keep all portrait versions and Storage objects.
BEGIN;
DO $$ BEGIN
 IF current_user<>'postgres' OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.reception_portrait_receipt_v1(uuid,uuid,uuid)') AND pg_get_userbyid(proowner)='postgres' AND prosecdef AND md5(prosrc)='d27932c791362873524c84e99202ceff')
 THEN RAISE EXCEPTION 'reception_portrait_receipt_recovery_source_mismatch';END IF;
END $$;
REVOKE ALL ON FUNCTION public.reception_portrait_receipt_v1(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
