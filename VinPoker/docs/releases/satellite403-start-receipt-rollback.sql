-- Optional CRITICAL DB rollback template; production requires scoped approval.
-- First restore verified 402 frontend (76d9188ee) without Start/action controls
-- and stop any new game consumers activated by this release. Preserve journals.
-- Keep controlled mode enabled for existing bound tables; do not route them into
-- practice controls. A frontend rollback can retain this read-only recovery API.
-- Never delete immutable attempts, receipts, hands, cards, results or tickets.
BEGIN;
DO $pin$
BEGIN
 IF to_regprocedure('public.op_tournament_get_start_receipt_v1(uuid,bigint,bigint,uuid,uuid)') IS NULL
  OR md5(pg_get_functiondef('public.op_tournament_get_start_receipt_v1(uuid,bigint,bigint,uuid,uuid)'::regprocedure)) IS DISTINCT FROM '35bd211233f3864e0b6b48929c914ddf' THEN
  RAISE EXCEPTION 'satellite403_rollback_definition_drift';
 END IF;
END $pin$;
DROP FUNCTION public.op_tournament_get_start_receipt_v1(uuid,bigint,bigint,uuid,uuid) RESTRICT;
COMMIT;
