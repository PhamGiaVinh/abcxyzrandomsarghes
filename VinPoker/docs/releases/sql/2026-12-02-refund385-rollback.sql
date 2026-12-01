-- Controlled rollback: suspend this refund write path, retain qualified role guards.
-- Requires approved target/scope. No history rewrite or migration-ledger edit.
-- Do not restore predecessor bodies with the demonstrated authority-after-wait gap.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $guard$ BEGIN
 IF current_user<>'postgres'
 OR (SELECT md5(replace(prosrc,E'\r','')) FROM pg_proc WHERE oid='public.cashier_floor_clear_refund_v1(uuid)'::regprocedure) IS DISTINCT FROM '2b642547e99a0802cd61cc69a4c0992d'
 OR (SELECT md5(replace(prosrc,E'\r','')) FROM pg_proc WHERE oid='public.cashier_complete_refund_v1(uuid,bigint,bigint,text,text)'::regprocedure) IS DISTINCT FROM 'e68dbd09a76dab380b133a9358c6eece'
 THEN RAISE EXCEPTION 'cashier_refund385_operation_drift';END IF;
END $guard$;
REVOKE EXECUTE ON FUNCTION public.cashier_floor_clear_refund_v1(uuid), public.cashier_complete_refund_v1(uuid,bigint,bigint,text,text) FROM authenticated;
COMMIT;
