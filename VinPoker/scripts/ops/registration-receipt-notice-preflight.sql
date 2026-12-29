-- Read-only gate for the capture migration only. Does not qualify cron or authorize deployment.
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '10s';
DO $check$
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'receipt_notice_role_mismatch';
  END IF;
  IF to_regnamespace('private') IS NULL
     OR to_regclass('public.seat_draw_receipts') IS NULL
     OR to_regclass('public.tournament_entries') IS NULL
     OR to_regclass('public.tournament_registrations') IS NULL
     OR to_regclass('public.notifications') IS NULL THEN
    RAISE EXCEPTION 'receipt_notice_missing_dependency';
  END IF;
  IF to_regclass('private.registration_notice_outbox_v1') IS NOT NULL
     OR to_regclass('private.registration_notice_settings_v1') IS NOT NULL
     OR to_regclass('private.registration_notice_attempts_v1') IS NOT NULL
     OR to_regprocedure('private.capture_registration_receipt_notice_v1()') IS NOT NULL
     OR to_regprocedure('private.deliver_registration_receipt_notices_v1()') IS NOT NULL
     OR EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.seat_draw_receipts'::regclass
                AND tgname='capture_registration_receipt_notice_v1') THEN
    RAISE EXCEPTION 'receipt_notice_catalog_collision';
  END IF;
  IF md5(replace(pg_get_functiondef(to_regprocedure('public.cashier_try_seat_paid_v1(uuid,uuid)')),chr(13),''))
       IS DISTINCT FROM '3dbd9d075dbd632fa9f508e04be0cb27'
     OR md5(replace(pg_get_functiondef(to_regprocedure('public.confirm_registration_and_assign_seat(uuid,uuid,text)')),chr(13),''))
       IS DISTINCT FROM '86e53f9bc81b77e30e8c549c27acaa0f' THEN
    RAISE EXCEPTION 'receipt_notice_source_drift';
  END IF;
END $check$;
ROLLBACK;
