-- Isolated SQL test after manual facts, before publication. No business writes.
BEGIN READ ONLY;
DO $test$
DECLARE f regprocedure := 'private.owner_digest_source_facts_v3(uuid,date,text)'::regprocedure;
BEGIN
  IF NOT EXISTS (SELECT FROM pg_proc WHERE oid=f AND proowner='postgres'::regrole
      AND NOT prosecdef AND provolatile='s'
      AND md5(replace(pg_get_functiondef(oid),chr(13),''))='383c9fc4bc2146570e530cfb488a6f1a')
    OR EXISTS (SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) r
               WHERE has_function_privilege(r,f,'EXECUTE')) THEN
    RAISE EXCEPTION 'digest_manual_facts_contract';
  END IF;
END $test$;
ROLLBACK;
