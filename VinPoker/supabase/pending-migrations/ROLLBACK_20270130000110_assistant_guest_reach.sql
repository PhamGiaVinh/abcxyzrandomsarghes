BEGIN;
DROP TRIGGER assistant_capture_z_guest_reach ON public.assistant_owner_support_days;
DROP FUNCTION public.assistant_snapshot_guest_reach();
DROP FUNCTION public.assistant_owner_claim(uuid,bigint);
ALTER FUNCTION public.assistant_claim_before_guest_reach(uuid,bigint) RENAME TO assistant_owner_claim;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
