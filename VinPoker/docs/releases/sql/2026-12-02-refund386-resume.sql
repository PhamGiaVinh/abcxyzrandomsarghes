-- Separately approved target/resumption scope only; no migration-ledger edit.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $guard$ BEGIN
 IF current_user<>'postgres'
 OR (SELECT md5(replace(prosrc,E'\r','')) FROM pg_proc WHERE oid='public.resolve_cashier_refund_v2(uuid,jsonb,text)'::regprocedure) IS DISTINCT FROM '4e50f2ff74b0f64a5df0cc0a5cc49772'
 OR (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid='public.resolve_cashier_refund_v2(uuid,jsonb,text)'::regprocedure) IS DISTINCT FROM 'postgres'
 OR has_function_privilege('anon','public.resolve_cashier_refund_v2(uuid,jsonb,text)','EXECUTE')
 OR has_function_privilege('service_role','public.resolve_cashier_refund_v2(uuid,jsonb,text)','EXECUTE')
 THEN RAISE EXCEPTION 'cashier_refund386_operation_drift'; END IF;
END $guard$;
GRANT EXECUTE ON FUNCTION public.resolve_cashier_refund_v2(uuid,jsonb,text) TO authenticated;
COMMIT;
