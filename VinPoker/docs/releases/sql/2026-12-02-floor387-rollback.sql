-- Approved target/scope only. Disable VITE_FLOOR_REFUND_CLEARANCE_V2 as part of rollback.
-- Suspend the Floor refund reader; retain qualified385 functions and all business history.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $guard$ BEGIN
 IF current_user<>'postgres'
 OR (SELECT md5(replace(prosrc,E'\r','')) FROM pg_proc WHERE oid='public.cashier_floor_refunds_v1(uuid)'::regprocedure) IS DISTINCT FROM '4437e625a1861d9345aa8ba1a98ce62f'
 OR (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid='public.cashier_floor_refunds_v1(uuid)'::regprocedure) IS DISTINCT FROM 'postgres'
 THEN RAISE EXCEPTION 'floor_refund387_operation_drift'; END IF;
END $guard$;
REVOKE EXECUTE ON FUNCTION public.cashier_floor_refunds_v1(uuid) FROM authenticated;
COMMIT;
