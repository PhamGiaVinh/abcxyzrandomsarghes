BEGIN;
DROP FUNCTION public.assistant_owner_claim(uuid,bigint);
ALTER FUNCTION public.assistant_claim_before_followup_effort(uuid,bigint) RENAME TO assistant_owner_claim;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
DROP FUNCTION public.assistant_compute_work(uuid,date,integer,date,date);
ALTER FUNCTION public.assistant_work_before_followup(uuid,date,integer,date,date) RENAME TO assistant_compute_work;
COMMIT;
