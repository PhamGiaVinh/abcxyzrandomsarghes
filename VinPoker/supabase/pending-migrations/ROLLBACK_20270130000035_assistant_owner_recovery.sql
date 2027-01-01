-- Pause the internal bot and drain sends. Do not change receipts or frozen snapshots.
BEGIN;
DROP FUNCTION public.assistant_owner_claim(uuid,bigint);
ALTER FUNCTION public.assistant_owner_claim_before_recovery(uuid,bigint) RENAME TO assistant_owner_claim;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
