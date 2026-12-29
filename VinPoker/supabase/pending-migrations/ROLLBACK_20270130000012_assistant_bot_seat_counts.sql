-- Reverse 012 before rolling back earlier claim wrappers. Preserve delivery receipts.
BEGIN;
DROP FUNCTION public.assistant_owner_claim(uuid,bigint);
ALTER FUNCTION public.assistant_claim_before_bot_seats(uuid,bigint) RENAME TO assistant_owner_claim;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
DROP FUNCTION public.assistant_bot_seat_counts(jsonb);
COMMIT;
