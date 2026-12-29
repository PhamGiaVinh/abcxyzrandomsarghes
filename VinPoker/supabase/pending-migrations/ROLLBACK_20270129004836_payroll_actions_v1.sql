BEGIN;
SET LOCAL lock_timeout='3s';
DO $$ DECLARE r record; BEGIN
 IF (SELECT count(*) FROM private.payroll_wrapper_backup_4836)<>5 THEN RAISE EXCEPTION 'backup_incomplete'; END IF;
 FOR r IN SELECT * FROM private.payroll_wrapper_backup_4836 LOOP
  IF pg_get_functiondef(r.signature::regprocedure) IS DISTINCT FROM r.installed THEN RAISE EXCEPTION 'wrapper_changed'; END IF;
  EXECUTE r.original;
 END LOOP;
END $$;
DROP FUNCTION public.set_payroll_delegate_v1(uuid,uuid,uuid,text,boolean),public.payroll_actions_v1(uuid,uuid);
DROP FUNCTION private.require_payroll_v1(uuid,uuid,text),private.payroll_can_v1(uuid,uuid,text);
ALTER TABLE private.payroll_delegation_v1 RENAME TO payroll_delegation_retired_4836;
COMMIT;
