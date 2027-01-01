-- Drain private digest workers. Retain all historical deliveries and evidence.
BEGIN;
DROP FUNCTION public.assistant_owner_claim(uuid,bigint);
ALTER FUNCTION public.assistant_claim_before_food_margin(uuid,bigint) RENAME TO assistant_owner_claim;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
DROP FUNCTION public.assistant_owner_food_margin(uuid,date,integer,jsonb);
NOTIFY pgrst,'reload schema';
COMMIT;
