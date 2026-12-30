-- Only with writers paused. No receipts or grants are removed.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $$ DECLARE r record; BEGIN
 IF (SELECT count(*) FROM private.pt_guards_4859)<>5 THEN RAISE EXCEPTION 'guard_snapshot'; END IF;
 FOR r IN TABLE private.pt_guards_4859 LOOP
  IF pg_get_functiondef(r.signature::regprocedure) IS DISTINCT FROM r.installed THEN RAISE EXCEPTION 'guard_changed %',r.signature; END IF;
  EXECUTE r.original;
 END LOOP;
END $$;
DROP TRIGGER pt_receipt_guard_4859 ON public.staff_pt_wage_payments;
DROP TRIGGER pt_receipt_guard_4859 ON public.dealer_pt_wage_payments;
DROP FUNCTION private.pt_receipt_guard_4859();
DROP TABLE private.pt_guards_4859;
COMMIT;
