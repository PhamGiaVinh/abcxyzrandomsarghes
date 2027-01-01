-- Preserve the evidence on prior reports.
BEGIN;
DROP TRIGGER assistant_capture_owner_food_costs ON public.assistant_owner_support_days;
DROP FUNCTION public.assistant_capture_food_costs();
COMMIT;
