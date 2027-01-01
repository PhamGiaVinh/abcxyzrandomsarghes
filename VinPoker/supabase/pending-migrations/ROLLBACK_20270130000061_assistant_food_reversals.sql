BEGIN;
DROP FUNCTION public.assistant_owner_food_revenue(jsonb);
ALTER FUNCTION public.assistant_food_net_before_breakdown(jsonb) RENAME TO assistant_owner_food_revenue;
COMMIT;
