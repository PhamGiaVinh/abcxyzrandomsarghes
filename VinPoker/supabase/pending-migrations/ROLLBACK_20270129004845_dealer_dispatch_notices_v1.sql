-- Disable dealerDispatchNotices first. Keep all receipts after first use.
BEGIN;
SET LOCAL lock_timeout='3s';
LOCK TABLE private.dealer_dispatch_reads_v1 IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS (SELECT FROM private.dealer_dispatch_reads_v1) THEN RAISE EXCEPTION 'reads_exist_keep_schema'; END IF;
END $$;
DROP FUNCTION public.dealer_dispatch_seen_v1(uuid,uuid,uuid,uuid,uuid,timestamptz,boolean);
DROP FUNCTION public.dealer_dispatch_notices_v1(uuid,uuid);
DROP TABLE private.dealer_dispatch_reads_v1;
COMMIT;
