-- Pause and drain owner deliveries first. Keep reports and receipts intact.
BEGIN;
DROP FUNCTION public.assistant_owner_claim(uuid,bigint);
ALTER FUNCTION public.assistant_claim_before_food_revenue(uuid,bigint) RENAME TO assistant_owner_claim;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
DROP FUNCTION public.assistant_owner_food_revenue(jsonb);
NOTIFY pgrst, 'reload schema';
COMMIT;
