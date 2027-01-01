-- Restore the prior frontend first. Preserve all requests and receipts.
BEGIN;
SET LOCAL lock_timeout='3s';
DROP FUNCTION public.get_my_open_buyin_intent_v1(uuid);
COMMIT;
