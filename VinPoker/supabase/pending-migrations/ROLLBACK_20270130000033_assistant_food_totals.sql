-- Keep all existing revisions intact.
BEGIN;
DROP TRIGGER assistant_capture_verified_food_totals ON public.assistant_owner_support_days;
DROP FUNCTION public.assistant_snapshot_food_totals();
COMMIT;
