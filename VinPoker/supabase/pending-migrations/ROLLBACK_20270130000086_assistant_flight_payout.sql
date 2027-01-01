-- Preserve all existing revisions and their evidence.
BEGIN;
DROP TRIGGER assistant_capture_verified_flight_payout ON public.assistant_owner_support_days;
DROP FUNCTION public.assistant_snapshot_flight_payout();
COMMIT;
