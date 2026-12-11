-- HOLD frontend opt-in first. Detach only this version's capture and publication.
-- Preserve every financial row and every immutable signal already captured.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='20s';
DO $guard$
BEGIN
 IF current_user<>'postgres'
 OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='public.finance_receipt_changes_v1'::regclass
  AND relowner='postgres'::regrole AND relrowsecurity)
 OR NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='public.finance_receipt_changes_v1'::regclass
  AND polname='finance_receipt_changes_read_v1' AND polcmd='r')
 OR NOT EXISTS(SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime'
  AND schemaname='public' AND tablename='finance_receipt_changes_v1')
 OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid='public.can_read_finance_receipt_changes_v1(uuid)'::regprocedure
  AND proowner='postgres'::regrole AND prosecdef AND provolatile='s'
  AND md5(replace(prosrc,chr(13),''))='136b1b194d55e9055032f1137351c2e0')
 OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid='floor_private.capture_finance_receipt_change_v1()'::regprocedure
  AND proowner='postgres'::regrole AND prosecdef
  AND md5(replace(prosrc,chr(13),''))='089b57865a5e2b6ced9aa6fb5678bd37')
 OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid='floor_private.finance_receipt_change_immutable_v1()'::regprocedure
  AND proowner='postgres'::regrole AND NOT prosecdef
  AND md5(replace(prosrc,chr(13),''))='0e9c2e6cdc72cd6bfebb913bb587b593')
 OR (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal
  AND ((tgrelid='public.tournament_registrations'::regclass AND tgname='finance_receipt_registration_change_v1')
   OR(tgrelid='public.cashier_refund_requests'::regclass AND tgname='finance_receipt_refund_change_v1'))
  AND tgfoid='floor_private.capture_finance_receipt_change_v1()'::regprocedure AND tgqual IS NULL AND tgenabled='O')<>2 THEN
  RAISE EXCEPTION 'finance_receipt_changes_rollback_drift';
 END IF;
END $guard$;
DROP TRIGGER finance_receipt_registration_change_v1 ON public.tournament_registrations;
DROP TRIGGER finance_receipt_refund_change_v1 ON public.cashier_refund_requests;
ALTER PUBLICATION supabase_realtime DROP TABLE public.finance_receipt_changes_v1;
COMMIT;
