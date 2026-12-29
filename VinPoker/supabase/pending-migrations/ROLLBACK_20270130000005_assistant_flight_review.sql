-- Retain all snapshots and delivery receipts.
BEGIN;
DROP FUNCTION public.assistant_owner_claim(uuid,bigint);
ALTER FUNCTION public.assistant_claim_before_flight_review(uuid,bigint) RENAME TO assistant_owner_claim;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
DROP TRIGGER assistant_capture_flight_review ON public.assistant_owner_support_days;
DROP FUNCTION public.assistant_snapshot_flight_review();
COMMIT;
