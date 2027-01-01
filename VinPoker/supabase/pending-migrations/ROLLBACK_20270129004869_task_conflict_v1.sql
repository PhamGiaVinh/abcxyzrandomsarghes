-- Disable task writes first. No task or history data is modified.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $patch$
DECLARE r record;
BEGIN
 IF (SELECT count(*) FROM private.task_conflicts_4869)<>4 THEN RAISE EXCEPTION 'task_conflict_catalog'; END IF;
 FOR r IN SELECT * FROM private.task_conflicts_4869 LOOP
  IF pg_get_functiondef(r.signature::regprocedure) IS DISTINCT FROM r.installed
  THEN RAISE EXCEPTION 'task_conflict_drift %',r.signature; END IF;
  EXECUTE r.original;
 END LOOP;
END $patch$;
DROP TABLE private.task_conflicts_4869;
COMMIT;
