-- Owned TEST qualification only until an exact production recovery scope is approved.
-- Keep all profile records and immutable request history; no data rewrite/drop.
BEGIN;
DO $$ BEGIN
 IF current_user<>'postgres' OR EXISTS (
  SELECT 1 FROM (VALUES
   ('public.get_reception_member_profile_v1(uuid,uuid)','732c26a48951bd4af6728833f5d99374'),
   ('public.update_reception_member_profile_v1(uuid,uuid,uuid,text,text,text,text,text)','519e5a68f75f9b052f7060dd8f82b284'),
   ('public.get_reception_profile_request_v1(uuid,uuid,uuid)','79e1cc6fa7fb6d83b323b5b304b8f8db')
  ) expected(signature,body_md5)
  LEFT JOIN pg_proc p ON p.oid=to_regprocedure(expected.signature)
  WHERE p.oid IS NULL OR pg_get_userbyid(p.proowner)<>'postgres' OR p.prosecdef IS NOT TRUE
   OR md5(replace(p.prosrc,E'\r\n',E'\n')) IS DISTINCT FROM expected.body_md5
 ) THEN RAISE EXCEPTION 'reception_profile_recovery_source_mismatch';END IF;
END $$;
REVOKE ALL ON FUNCTION public.get_reception_member_profile_v1(uuid,uuid),
 public.update_reception_member_profile_v1(uuid,uuid,uuid,text,text,text,text,text),
 public.get_reception_profile_request_v1(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
