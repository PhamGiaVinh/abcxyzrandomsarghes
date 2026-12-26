-- Disable the Floor review UI first. Preserve receipts and paid registrations.
BEGIN;
SET LOCAL lock_timeout='3s';
DROP FUNCTION public.get_floor_paid_seat_review_v1(uuid,uuid);
COMMIT;
