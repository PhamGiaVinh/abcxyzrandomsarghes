-- Restore the prior frontend first. Existing receipts remain unchanged.
BEGIN;
SET LOCAL lock_timeout='3s';
DROP FUNCTION public.my_final_receipt_v1(uuid);
NOTIFY pgrst, 'reload schema';
COMMIT;
