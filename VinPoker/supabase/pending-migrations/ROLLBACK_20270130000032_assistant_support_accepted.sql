BEGIN;
DROP FUNCTION public.assistant_owner_claim(uuid,bigint);
ALTER FUNCTION public.assistant_claim_before_support_accepted(uuid,bigint) RENAME TO assistant_owner_claim;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
DROP TRIGGER assistant_capture_telegram_support ON public.assistant_owner_support_days;
DROP FUNCTION public.assistant_snapshot_support_accepted();
COMMIT;
