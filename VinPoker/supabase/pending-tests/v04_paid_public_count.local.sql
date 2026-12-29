-- Disposable DB only. Run after each committed cashier step with psql
-- -v tour=<fixture uuid> -v expected=<count> -v ON_ERROR_STOP=1.
-- One app registration, current_players=9, total_pay=100000, no open table.
-- Unpaid => 0, +40000 => 0, +60000 awaiting seat => 1, seated => 1.
BEGIN READ ONLY;
SELECT set_config('test.tour', :'tour', true), set_config('test.expected', :'expected', true);
DO $test$
DECLARE
  tour uuid := current_setting('test.tour')::uuid;
  expected bigint := current_setting('test.expected')::bigint;
  actor text;
  result jsonb;
BEGIN
  FOREACH actor IN ARRAY ARRAY['anon','authenticated'] LOOP
    EXECUTE format('SET LOCAL ROLE %I',actor);
    result := public.get_public_tournament_registration_summary_v1(tour);
    IF result IS DISTINCT FROM jsonb_build_object(
      'ok',true,'source','canonical_registration_v1','tournament_id',tour,
      'registration_count',expected
    ) THEN
      RAISE EXCEPTION 'Unexpected public registration count or response fields for %',actor;
    END IF;
    IF public.get_public_tournament_registration_summary_v1(NULL)
        IS DISTINCT FROM '{"ok":false,"error":"invalid_request"}'::jsonb THEN
      RAISE EXCEPTION 'Missing ID should be rejected';
    END IF;
    RESET ROLE;
  END LOOP;
END;
$test$;
ROLLBACK;
