-- Only after the day screen consumer is rolled back. No attendance or schedule writes.
BEGIN;
SET LOCAL lock_timeout = '3s';
DROP FUNCTION public.get_my_current_dealer_table_v1(uuid,uuid);
COMMIT;
