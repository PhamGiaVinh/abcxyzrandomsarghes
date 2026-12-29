-- Disable collection first. Preserve the receipt ledger and all report revisions.
BEGIN;
DROP FUNCTION public.assistant_owner_claim(uuid,bigint);
ALTER FUNCTION public.assistant_claim_before_lookups(uuid,bigint) RENAME TO assistant_owner_claim;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
DROP TRIGGER assistant_capture_lookups ON public.assistant_owner_support_days;
DROP FUNCTION public.assistant_snapshot_lookups();
DROP FUNCTION public.assistant_lookup_accepted(uuid,bigint,bigint,bigint,bigint,bigint,text);
COMMIT;