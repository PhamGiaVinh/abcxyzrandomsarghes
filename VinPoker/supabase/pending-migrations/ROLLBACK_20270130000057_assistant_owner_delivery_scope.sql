-- Drain workers first. Preserve the recorded scope of every delivery.
BEGIN;
DROP FUNCTION public.assistant_owner_authorize(uuid,bigint,uuid,bigint,bigint,date,integer);
ALTER FUNCTION public.assistant_authorize_before_delivery_scope(uuid,bigint,uuid,bigint,bigint,date,integer)
 RENAME TO assistant_owner_authorize;
DROP FUNCTION public.assistant_owner_claim(uuid,bigint);
ALTER FUNCTION public.assistant_claim_before_delivery_scope(uuid,bigint) RENAME TO assistant_owner_claim;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint),
 public.assistant_owner_authorize(uuid,bigint,uuid,bigint,bigint,date,integer) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
