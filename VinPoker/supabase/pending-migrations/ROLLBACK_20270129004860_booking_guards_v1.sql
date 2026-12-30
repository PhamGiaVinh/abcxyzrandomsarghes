-- Only with writers paused. No messages, tasks or read receipts are removed.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $$ DECLARE r record; BEGIN
 IF (SELECT count(*) FROM private.booking_guards_4860)<>9 THEN RAISE EXCEPTION 'guard_snapshot'; END IF;
 FOR r IN TABLE private.booking_guards_4860 LOOP
  IF pg_get_functiondef(r.signature::regprocedure) IS DISTINCT FROM r.installed THEN RAISE EXCEPTION 'guard_changed %',r.signature; END IF;
  EXECUTE r.original;
 END LOOP;
END $$;
DROP TABLE private.booking_guards_4860;
COMMIT;
