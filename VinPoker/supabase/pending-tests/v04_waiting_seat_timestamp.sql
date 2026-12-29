-- Disposable TEST only, after the patch. Set test.waiting_registration_id to
-- a paid, waiting, error-free registration with no available table.
BEGIN;
DO $test$
DECLARE
  target uuid := current_setting('test.waiting_registration_id')::uuid;
  actor uuid;
  original tid;
  result jsonb;
BEGIN
  IF current_database() NOT LIKE 'vinpoker_test_%'
     AND current_database() <> 'vinpoker_v11_finance420_20261208un' THEN
    RAISE EXCEPTION 'requires a disposable VinPoker fixture';
  END IF;
  SELECT r.ctid, m.actor_id INTO STRICT original, actor
  FROM public.tournament_registrations r
  JOIN public.cashier_buyin_movements m ON m.registration_id=r.id
  WHERE r.id=target AND r.status='pending' AND r.cashier_paid_at IS NOT NULL
    AND r.cashier_seating_error IS NULL AND m.direction='in' AND m.method='cash'
  ORDER BY m.id LIMIT 1 FOR UPDATE OF r;

  result := public.cashier_try_seat_paid_v1(target, gen_random_uuid());
  IF result->>'error' IS DISTINCT FROM 'actor_not_allowed' THEN
    RAISE EXCEPTION 'unrelated actor not rejected';
  END IF;
  result := public.cashier_try_seat_paid_v1(target, actor);
  -- now() is stable in a transaction. Check row version to detect a no-op write.
  IF result->>'seating_state' IS DISTINCT FROM 'waiting'
     OR NOT EXISTS (SELECT 1 FROM public.tournament_registrations WHERE id=target AND ctid=original) THEN
    RAISE EXCEPTION 'unchanged queue entry rewritten';
  END IF;
  UPDATE public.tournament_registrations SET cashier_seating_error='TEST_prior_error' WHERE id=target;
  result := public.cashier_try_seat_paid_v1(target, actor);
  IF result->>'seating_state' IS DISTINCT FROM 'waiting'
     OR NOT EXISTS (SELECT 1 FROM public.tournament_registrations WHERE id=target AND cashier_seating_error IS NULL) THEN
    RAISE EXCEPTION 'previous error not cleared';
  END IF;
END
$test$;
ROLLBACK;
