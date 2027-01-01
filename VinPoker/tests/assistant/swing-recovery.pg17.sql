-- Worker processes remain absent. Only the artificial DDL locks have ended.
BEGIN;
SET LOCAL lock_timeout='1s';
DO $$
DECLARE run uuid:='a6700000-0000-4000-8000-000000000001';
BEGIN
 DELETE FROM public.dealer_shift_assignments WHERE run_id=run AND status='draft' AND id='a6700000-0000-4000-8000-000000000002';
 IF NOT FOUND THEN RAISE EXCEPTION 'missing draft assignment'; END IF;
 DELETE FROM public.dealer_schedule_runs WHERE id=run AND status='draft';
 IF NOT FOUND THEN RAISE EXCEPTION 'draft removal failed'; END IF;
END $$;
ROLLBACK;
