-- Restore the previous Edge reader before removing the service-only lookup.
BEGIN;
SET LOCAL lock_timeout='3s';
DROP FUNCTION public.final_receipt_seed_v1(uuid,uuid,uuid);
NOTIFY pgrst, 'reload schema';
COMMIT;
