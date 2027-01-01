-- Disable delegated PT UI first. Preserve all existing payments, grants and audit records.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $$ DECLARE r record;
BEGIN
 IF (SELECT count(*) FROM private.pt_functions_4838)<>2 THEN RAISE EXCEPTION 'missing_pt_backup'; END IF;
 FOR r IN SELECT * FROM private.pt_functions_4838 LOOP
  IF pg_get_functiondef(r.signature::regprocedure) IS DISTINCT FROM r.installed
    THEN RAISE EXCEPTION 'pt_function_changed %',r.signature; END IF;
  EXECUTE r.original;
 END LOOP;
END $$;
DROP TABLE private.pt_functions_4838;
DROP FUNCTION private.require_pt_payment_4838(uuid,boolean);
COMMIT;
