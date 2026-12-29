BEGIN;
DROP FUNCTION public.assistant_owner_claim(uuid,bigint);
ALTER FUNCTION public.assistant_claim_before_reminders(uuid,bigint) RENAME TO assistant_owner_claim;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
