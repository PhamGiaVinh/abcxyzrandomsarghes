-- Separately approved target/resumption scope only; no migration-ledger edit.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $guard$ BEGIN
 IF current_user<>'postgres'
 OR (SELECT md5(replace(prosrc,E'\r','')) FROM pg_proc WHERE oid='public.cashier_floor_refunds_v1(uuid)'::regprocedure) IS DISTINCT FROM '4437e625a1861d9345aa8ba1a98ce62f'
 OR (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid='public.cashier_floor_refunds_v1(uuid)'::regprocedure) IS DISTINCT FROM 'postgres'
 OR has_function_privilege('anon','public.cashier_floor_refunds_v1(uuid)','EXECUTE')
 OR has_function_privilege('service_role','public.cashier_floor_refunds_v1(uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'floor_refund387_operation_drift'; END IF;
END $guard$;
GRANT EXECUTE ON FUNCTION public.cashier_floor_refunds_v1(uuid) TO authenticated;
COMMIT;
