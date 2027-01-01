BEGIN;
DROP TRIGGER assistant_capture_verified_food_totals_support ON public.assistant_owner_support_days;
DROP FUNCTION public.assistant_capture_food_support();
DROP FUNCTION public.assistant_food_support(jsonb,jsonb);
COMMIT;
