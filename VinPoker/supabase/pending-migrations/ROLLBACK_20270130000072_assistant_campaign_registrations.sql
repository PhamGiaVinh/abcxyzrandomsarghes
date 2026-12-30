-- Drain workers first. Historical report values remain available.
BEGIN;
DROP FUNCTION public.assistant_owner_claim(uuid,bigint);
ALTER FUNCTION public.assistant_claim_before_campaign_registrations(uuid,bigint) RENAME TO assistant_owner_claim;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
DROP TRIGGER assistant_capture_registrations_campaign ON public.assistant_owner_support_days;
DROP FUNCTION public.assistant_capture_campaign_registrations();
NOTIFY pgrst,'reload schema';
COMMIT;
