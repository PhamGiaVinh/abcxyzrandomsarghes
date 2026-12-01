-- Explicitly approved resumption only, after exact body/ACL/runtime review.
-- No migration reapply or ledger edit. Grant only the existing authenticated callers.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $guard$ BEGIN
 IF current_user<>'postgres'
 OR (SELECT md5(replace(prosrc,E'\r','')) FROM pg_proc WHERE oid='public.cashier_floor_clear_refund_v1(uuid)'::regprocedure) IS DISTINCT FROM '2b642547e99a0802cd61cc69a4c0992d'
 OR (SELECT md5(replace(prosrc,E'\r','')) FROM pg_proc WHERE oid='public.cashier_complete_refund_v1(uuid,bigint,bigint,text,text)'::regprocedure) IS DISTINCT FROM 'e68dbd09a76dab380b133a9358c6eece'
 THEN RAISE EXCEPTION 'cashier_refund385_operation_drift';END IF;
END $guard$;
GRANT EXECUTE ON FUNCTION public.cashier_floor_clear_refund_v1(uuid), public.cashier_complete_refund_v1(uuid,bigint,bigint,text,text) TO authenticated;
COMMIT;
