-- Candidate only. Requires the exact registration identity actor from 20261208202024.
-- Recovery: use the paired guarded rollback or reception_registration_identity_api_hold_v1.sql.
-- Preserve the original exception message, membership checks, ownership and grants.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $patch$
DECLARE
  actor_fn constant regprocedure := 'private.registration_identity_actor_v1(uuid,uuid)'::regprocedure;
  definition text := replace(pg_get_functiondef(actor_fn), chr(13), '');
  anchor constant text := $$'registration_identity_subject_not_found' USING ERRCODE='P0002'$$;
  replacement constant text := $$'registration_identity_subject_not_found' USING ERRCODE='PT404'$$;
  original_acl aclitem[];
BEGIN
  SELECT proacl INTO STRICT original_acl FROM pg_proc WHERE oid = actor_fn;
  IF current_user <> 'postgres'
     OR (SELECT proowner FROM pg_proc WHERE oid = actor_fn) <> 'postgres'::regrole
     OR md5(definition) IS DISTINCT FROM 'a3fae923d19232cbfd8fc5c0c259904e'
     OR array_length(string_to_array(definition, anchor), 1) IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'registration_identity_status_parent_drift';
  END IF;
  EXECUTE replace(definition, anchor, replacement);
  IF md5(replace(pg_get_functiondef(actor_fn), chr(13), '')) IS DISTINCT FROM 'b61711534bd95a62a995e6bbc2e3fd5c'
     OR (SELECT proacl FROM pg_proc WHERE oid = actor_fn) IS DISTINCT FROM original_acl THEN
    RAISE EXCEPTION 'registration_identity_status_result_drift';
  END IF;
END $patch$;
COMMIT;
