-- Rollback of pending alternative to 20261218021000, never apply both. Only for the
-- paid-guard branch with receipt-trigger notifications. No change to delivery.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
DO $patch$
DECLARE
  target regprocedure := 'public.cashier_try_seat_paid_v1(uuid,uuid)'::regprocedure;
  body text := replace(pg_get_functiondef(target), chr(13), '');
  prior text := $old$IF v_result->>'error' IN ('no_table_available','no_seat_available') THEN
    UPDATE public.tournament_registrations SET cashier_seating_error=NULL WHERE id=v_reg.id;$old$;
  revised text := left(prior, -1) || ' AND cashier_seating_error IS NOT NULL;';
  original_acl aclitem[] := (SELECT proacl FROM pg_proc WHERE oid=target);
BEGIN
  IF current_user <> 'postgres' OR md5(body) <> '59bed516d5db9e306924d4fca8faf499'
     OR NOT EXISTS (SELECT FROM pg_proc WHERE oid=target AND proowner='postgres'::regrole)
     OR NOT EXISTS (
       SELECT FROM pg_trigger
       WHERE tgrelid='public.seat_draw_receipts'::regclass
         AND tgname='capture_registration_receipt_notice_v1'
         AND tgfoid='private.capture_registration_receipt_notice_v1()'::regprocedure
         AND tgtype=5 AND tgenabled IN ('O','A') AND tgqual IS NULL AND NOT tgisinternal
     ) THEN
    RAISE EXCEPTION 'unexpected V04 seating or receipt trigger';
  END IF;
  EXECUTE replace(body, revised, prior);
  IF md5(replace(pg_get_functiondef(target), chr(13), '')) <> '4ecf0a8c285884f3e6e459f258f17768'
     OR (SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM original_acl THEN
    RAISE EXCEPTION 'unexpected V04 seating result or privileges';
  END IF;
END
$patch$;
COMMIT;
