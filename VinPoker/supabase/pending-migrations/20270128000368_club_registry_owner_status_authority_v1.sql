-- Prevent raw client Media/owner writes from changing financial club authority.
-- Existing global Media can edit content, but ownership/review status is admin-only.
-- SOURCE ONLY; owner GO for an exact release is still required.
-- ROLLBACK: keep this guard; forward-fix a legitimate admin/service path if needed.
-- Removing it reopens the demonstrated raw Media ownership takeover.
BEGIN;
SET LOCAL search_path=pg_catalog,public;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
DO $guard$ DECLARE actual text; BEGIN
 IF to_regprocedure('floor_private.guard_club_registry_authority_v1()') IS NOT NULL
 OR EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.clubs'::regclass AND tgname='club_registry_owner_status_guard_v1') THEN
  RAISE EXCEPTION 'club_registry_guard_target_already_present' USING ERRCODE='55000'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='floor_private' AND pg_get_userbyid(nspowner)='postgres'
 AND NOT has_schema_privilege('authenticated',oid,'CREATE') AND NOT has_schema_privilege('anon',oid,'CREATE')) THEN
  RAISE EXCEPTION 'club_registry_guard_private_schema_drift' USING ERRCODE='55000'; END IF;
 SELECT md5(jsonb_build_object('owner',pg_get_userbyid(c.relowner),'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,'acl',c.relacl::text,
'columns',(SELECT jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),'notnull',a.attnotnull,'acl',a.attacl::text) ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),
'policies',(SELECT jsonb_agg(jsonb_build_object('name',p.polname,'permissive',p.polpermissive,'command',p.polcmd::text,'roles',ARRAY(SELECT CASE WHEN r=0 THEN 'PUBLIC' ELSE pg_get_userbyid(r) END FROM unnest(p.polroles) r ORDER BY 1),'using',pg_get_expr(p.polqual,p.polrelid),'check',pg_get_expr(p.polwithcheck,p.polrelid)) ORDER BY p.polname) FROM pg_policy p WHERE p.polrelid=c.oid),
'triggers',(SELECT jsonb_agg(jsonb_build_object('name',t.tgname,'enabled',t.tgenabled::text,'definition',pg_get_triggerdef(t.oid,true),'function_definition_md5',md5(pg_get_functiondef(t.tgfoid))) ORDER BY t.tgname) FROM pg_trigger t WHERE t.tgrelid=c.oid AND NOT t.tgisinternal))::text) INTO actual FROM pg_class c WHERE c.oid='public.clubs'::regclass;
 IF actual IS DISTINCT FROM '714f3e6d1aef30a6dbd2cdce34af565f' THEN
  RAISE EXCEPTION 'club_registry_guard_catalog_drift' USING ERRCODE='55000'; END IF;
 IF (SELECT md5(pg_get_functiondef(to_regprocedure('public.has_role(uuid,public.app_role)')))) IS DISTINCT FROM '187a79a40c4f51499677e49b6aa4e456' THEN
  RAISE EXCEPTION 'club_registry_guard_role_helper_drift' USING ERRCODE='55000'; END IF;
END $guard$;
CREATE FUNCTION floor_private.guard_club_registry_authority_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
BEGIN
 IF (NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.status IS DISTINCT FROM OLD.status)
 AND (current_user IN ('anon','authenticated') OR coalesce(auth.role(),'') IN ('anon','authenticated'))
 AND NOT coalesce(public.has_role(auth.uid(),'super_admin'::public.app_role),false) THEN
  RAISE EXCEPTION 'club ownership and review status require administrator authority' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $fn$;
ALTER FUNCTION floor_private.guard_club_registry_authority_v1() OWNER TO postgres;
REVOKE ALL ON FUNCTION floor_private.guard_club_registry_authority_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER club_registry_owner_status_guard_v1 BEFORE UPDATE OF owner_id,status ON public.clubs
FOR EACH ROW EXECUTE FUNCTION floor_private.guard_club_registry_authority_v1();
COMMIT;
