BEGIN;
SET LOCAL lock_timeout='3s';
DROP FUNCTION public.get_flight_entry_detail_v1(uuid,uuid,uuid,uuid,text,timestamptz,uuid);
COMMIT;
