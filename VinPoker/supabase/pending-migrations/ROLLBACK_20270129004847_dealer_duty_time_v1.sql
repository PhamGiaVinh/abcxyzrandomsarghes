-- Disable dealerDutyTime first. The legacy read and arrival receipt remain intact.
BEGIN;
SET LOCAL lock_timeout='3s';
DROP FUNCTION public.dealer_duty_time_v1(uuid,uuid);
COMMIT;
