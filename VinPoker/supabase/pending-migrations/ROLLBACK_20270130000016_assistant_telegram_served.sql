-- Preserve report revisions and lookup receipts.
BEGIN;
DROP FUNCTION public.assistant_owner_claim(uuid,bigint);
ALTER FUNCTION public.assistant_claim_before_served(uuid,bigint) RENAME TO assistant_owner_claim;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
DROP TRIGGER assistant_capture_telegram_served ON public.assistant_owner_support_days;
DROP FUNCTION public.assistant_snapshot_telegram_served();
COMMIT;
