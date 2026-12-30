-- Preserve existing owner reports.
BEGIN;
DROP TRIGGER assistant_capture_verified_food_totals_margin ON public.assistant_owner_support_days;
DROP FUNCTION public.assistant_capture_food_margin();
DROP FUNCTION public.assistant_food_margin(jsonb,jsonb);
COMMIT;
