-- Drain workers first. Retain snapshots and all delivery receipts.
BEGIN;
DROP FUNCTION public.assistant_owner_claim(uuid,bigint);
ALTER FUNCTION public.assistant_claim_before_daily_food_counts(uuid,bigint) RENAME TO assistant_owner_claim;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
