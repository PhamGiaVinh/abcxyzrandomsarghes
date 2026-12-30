-- Drain the internal bot before restoring the previous claim. Leave delivery evidence intact.
BEGIN;
DROP FUNCTION public.assistant_owner_claim(uuid,bigint);
ALTER FUNCTION public.assistant_claim_before_tour_cohort(uuid,bigint) RENAME TO assistant_owner_claim;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
DROP FUNCTION public.assistant_owner_tour_cohort(jsonb,jsonb);
NOTIFY pgrst, 'reload schema';
COMMIT;
