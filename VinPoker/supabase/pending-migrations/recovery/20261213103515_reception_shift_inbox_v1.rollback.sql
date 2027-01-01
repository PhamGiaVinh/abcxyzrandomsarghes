-- Stop new sends. Keep existing receipts, notifications and pending delivery history.
BEGIN;
SET LOCAL lock_timeout='3s';
REVOKE EXECUTE ON FUNCTION public.send_reception_shift_notice_v1(uuid,uuid,integer,timestamptz,uuid)
  FROM authenticated;
COMMIT;
