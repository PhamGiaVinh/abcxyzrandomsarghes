-- Controlled endpoint HOLD for the new registration reader only.
-- Preserve all requests, registrations, payments, memberships and source code.
-- This is not a data rollback or authority to apply to production.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
DO $guard$ BEGIN
 IF current_user<>'postgres' OR NOT EXISTS(
  SELECT 1 FROM pg_proc
  WHERE oid=to_regprocedure('public.lookup_reception_registrations_v1(uuid,text)')
   AND md5(prosrc)='895e827e981ae611396c0e6d7d18a3e6'
   AND proowner='postgres'::regrole AND prosecdef AND provolatile='v'
   AND prokind='f' AND prorettype='jsonb'::regtype
   AND pg_get_function_arguments(oid)='p_club_id uuid, p_term text'
   AND proconfig=ARRAY['search_path=""']::text[]
 ) THEN RAISE EXCEPTION 'reception_registration_queue_hold_catalog_drift';END IF;
END $guard$;
REVOKE ALL ON FUNCTION public.lookup_reception_registrations_v1(uuid,text)
 FROM PUBLIC,anon,authenticated,service_role;
DO $post$ BEGIN
 IF EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role'])r
  WHERE has_function_privilege(r,'public.lookup_reception_registrations_v1(uuid,text)','EXECUTE'))
 THEN RAISE EXCEPTION 'reception_registration_queue_hold_acl_failed';END IF;
END $post$;
COMMIT;
