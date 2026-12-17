-- Run on the disposable N497 copy with an active TEST owner login.
-- Missing subjects must stop all four entry points before any change.
BEGIN;
SET LOCAL statement_timeout = '10s';
DO $setup$
DECLARE
  c uuid;
  u uuid;
  sid uuid;
BEGIN
  IF current_database() <> 'vinpoker_test_floor_n497' THEN
    RAISE EXCEPTION 'isolated_test_required';
  END IF;
  SELECT clubs.id, s.user_id, s.id INTO STRICT c, u, sid
  FROM public.clubs
  JOIN auth.sessions s ON s.user_id = clubs.owner_id
  JOIN auth.users usr ON usr.id = s.user_id
  WHERE usr.deleted_at IS NULL AND usr.is_anonymous IS NOT TRUE
    AND (s.not_after IS NULL OR s.not_after > clock_timestamp())
    AND (usr.banned_until IS NULL OR usr.banned_until <= clock_timestamp())
  ORDER BY s.created_at DESC LIMIT 1;
  PERFORM set_config('test.identity_club', c::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object(
    'role','authenticated','sub',u,'session_id',sid,
    'exp',extract(epoch FROM clock_timestamp()) + 60)::text, true);
END $setup$;
SET LOCAL ROLE authenticated;
DO $test$
DECLARE
  c uuid := current_setting('test.identity_club')::uuid;
  missing uuid := gen_random_uuid();
  request_id uuid := gen_random_uuid();
BEGIN
  FOR op IN 1..4 LOOP
    BEGIN
      CASE op
        WHEN 1 THEN PERFORM public.get_reception_registration_identity_v1(c, missing, NULL);
        WHEN 2 THEN PERFORM public.get_reception_registration_identity_request_v1(c, missing, request_id);
        WHEN 3 THEN PERFORM public.save_reception_registration_identity_v1(
          c, missing, request_id, 0, NULL, 'TEST', 'TEST', false);
        WHEN 4 THEN PERFORM public.cancel_reception_registration_identity_v1(c, missing, request_id);
      END CASE;
      RAISE EXCEPTION 'unexpected success for operation %', op;
    EXCEPTION WHEN SQLSTATE 'PT404' THEN
      IF SQLERRM <> 'registration_identity_subject_not_found' THEN RAISE; END IF;
    END;
  END LOOP;
END $test$;
ROLLBACK;
