-- Quiesce monthly writers first. This restores broader legacy gates and never changes payment records.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $$ DECLARE r record; BEGIN
 IF (SELECT count(*) FROM private.staff_month_backup_4870)<>5 THEN RAISE EXCEPTION 'backup_incomplete'; END IF;
 FOR r IN SELECT * FROM private.staff_month_backup_4870 LOOP
  IF pg_get_functiondef(r.signature::regprocedure) IS DISTINCT FROM r.installed THEN RAISE EXCEPTION 'staff_month_changed'; END IF;
  EXECUTE r.original;
 END LOOP;
END $$;
DROP FUNCTION public.staff_month_actions_v1(uuid,integer,integer);
DROP FUNCTION private.staff_month_guard_v1(uuid,integer,integer,text);
DROP FUNCTION private.staff_month_independent_v1(uuid,integer,integer,uuid);
DROP TABLE private.staff_month_backup_4870;
COMMIT;
