-- CRITICAL408 API rollback; requires explicit production release approval.
-- Revert/disable result-controls UI first. Preserve every parent result/request/ticket/money row.
BEGIN;
DO $pins$ DECLARE p record;BEGIN FOR p IN SELECT * FROM(VALUES ('public.op_tournament_get_result_controls_v1(uuid,uuid,uuid)','711c9c1d37c3ffd4f5b4e2ea56dfc5fc'),('public.op_tournament_issue_result_v2(uuid,bigint,uuid,uuid,uuid)','f43dc6b0c9c389085ad59568640e808b'),('public.op_tournament_close_result_v2(uuid,bigint,text,uuid,uuid,uuid)','8af2278cfc27f626887fa3b936b13c43'),('public.op_tournament_get_result_receipt_v1(uuid,text,jsonb,uuid,uuid,uuid)','1ac76f72979db2fc664e1871a1a364fd'),('public.op_tournament_lock_result_v2(uuid,uuid,bigint,jsonb,text,uuid,uuid,uuid)','c18f0a266ddf29fe5be6605ed24b62ff'),('online_tournament_private.assert_result_actor_v1(uuid,uuid,uuid,text)','71904514add90377666a903cfc591e04'))x(sig,digest)LOOP IF to_regprocedure(p.sig)IS NULL OR md5(pg_get_functiondef(to_regprocedure(p.sig)))IS DISTINCT FROM p.digest THEN RAISE EXCEPTION 'tournament408_rollback_source_drift';END IF;END LOOP;END $pins$;
DROP FUNCTION public.op_tournament_get_result_controls_v1(uuid,uuid,uuid);
DROP FUNCTION public.op_tournament_issue_result_v2(uuid,bigint,uuid,uuid,uuid);
DROP FUNCTION public.op_tournament_close_result_v2(uuid,bigint,text,uuid,uuid,uuid);
DROP FUNCTION public.op_tournament_get_result_receipt_v1(uuid,text,jsonb,uuid,uuid,uuid);
DROP FUNCTION public.op_tournament_lock_result_v2(uuid,uuid,bigint,jsonb,text,uuid,uuid,uuid);
DROP FUNCTION online_tournament_private.assert_result_actor_v1(uuid,uuid,uuid,text);
COMMIT;
