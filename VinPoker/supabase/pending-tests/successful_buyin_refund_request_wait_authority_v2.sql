-- Read-only postcheck after an actual GoTrue/SDK/PostgREST refund request
-- waited on an owned tournament lock, then lost cashier membership.
-- psql -v registration=... -v cashier=... -v club=... -f this-file
BEGIN READ ONLY;
SELECT set_config('test.registration',:'registration',true),
 set_config('test.cashier',:'cashier',true),set_config('test.club',:'club',true);
DO $test$
BEGIN
 IF current_user<>'postgres' OR inet_server_port()<>5588
 OR current_setting('data_directory')<>'/tmp/vinpoker-scheduled-source-20261205-v1/data' THEN
  RAISE EXCEPTION 'requires_owned_native_test_target'; END IF;
 IF coalesce(public.is_club_cashier(current_setting('test.cashier')::uuid,
   current_setting('test.club')::uuid),false) IS TRUE THEN
  RAISE EXCEPTION 'fixture_must_have_current_cashier_authority_revoked'; END IF;
 IF EXISTS(SELECT 1 FROM public.cashier_refund_requests
           WHERE registration_id=current_setting('test.registration')::uuid) THEN
  RAISE EXCEPTION 'revoked_after_tour_wait_must_not_create_refund_request'; END IF;
 IF EXISTS(SELECT 1 FROM public.cashier_buyin_movements
   WHERE registration_id=current_setting('test.registration')::uuid AND direction='out') THEN
  RAISE EXCEPTION 'revoked_after_tour_wait_must_not_create_payout'; END IF;
END $test$;
SELECT 'SCOPED_REFUND_REQUEST_AUTHORITY_POSTCHECK_PASS' AS result;
ROLLBACK;
