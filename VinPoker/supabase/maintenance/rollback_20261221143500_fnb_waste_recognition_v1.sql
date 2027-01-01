-- Roll back the two readers only. Never erase the underlying refund receipts.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $rollback$
DECLARE r record;
BEGIN
 IF (SELECT count(*) FROM floor_private.fnb_waste_report_backup_v1)<>2 THEN
  RAISE EXCEPTION 'fnb_report_backup_incomplete';
 END IF;
 FOR r IN SELECT * FROM floor_private.fnb_waste_report_backup_v1 LOOP
  IF md5(pg_get_functiondef(r.signature::regprocedure)) IS DISTINCT FROM r.applied_hash THEN
   RAISE EXCEPTION 'fnb_report_reader_changed';
  END IF;
  EXECUTE r.original_ddl;
 END LOOP;
END $rollback$;
DROP TABLE floor_private.fnb_waste_report_backup_v1;
COMMIT;
