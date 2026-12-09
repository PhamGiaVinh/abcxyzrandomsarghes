-- Owned TEST qualification only until exact production recovery is approved.
-- Preserve created members, creation receipts and audited card requests.
BEGIN;
DO $$ BEGIN
 IF current_user<>'postgres' OR EXISTS(
  SELECT 1 FROM (VALUES
   ('public.create_reception_member_v1(uuid,uuid,text,text,text,text,text)','e56b0eb7df9b4ee0155a81287329b7a6'),
   ('public.get_reception_member_creation_v1(uuid,uuid)','c19dd41b52e6b069af30b4fef5a50da4')
  ) expected(signature,body_md5)
  LEFT JOIN pg_proc p ON p.oid=to_regprocedure(expected.signature)
  WHERE p.oid IS NULL OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres' OR p.prosecdef IS NOT TRUE
   OR md5(replace(p.prosrc,E'\r\n',E'\n')) IS DISTINCT FROM expected.body_md5
 ) THEN RAISE EXCEPTION 'reception_member_create_recovery_source_mismatch';END IF;
END $$;
REVOKE ALL ON FUNCTION public.create_reception_member_v1(uuid,uuid,text,text,text,text,text),
 public.get_reception_member_creation_v1(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
