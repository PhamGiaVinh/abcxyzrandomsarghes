-- CRITICAL rollback: wrapper-only; retains audit and original API/history. Requires approved target.
BEGIN;
DO $guard$ DECLARE p record; BEGIN
 FOR p IN SELECT * FROM (VALUES
 ('public.op_tournament_get_corrections_v1(uuid,uuid,uuid)','288eb0adbcb95e3c844264f4e83c0c59'),
 ('public.op_tournament_request_result_correction_v2(uuid,bigint,jsonb,text,uuid,uuid,uuid)','d5ed761dd551b00f2af701410febf1e7'),
 ('public.op_tournament_hold_ticket_correction_v2(uuid,uuid,uuid,text,uuid,uuid,uuid,uuid)','2f8cd04161905b528214bf32dc7af4a6')) x(signature,digest) LOOP
 IF to_regprocedure(p.signature) IS NULL OR md5(replace(pg_get_functiondef(to_regprocedure(p.signature)),chr(13),'')) IS DISTINCT FROM p.digest THEN RAISE EXCEPTION 'result_correction_rollback_drift: %',p.signature; END IF;
 END LOOP;
END $guard$;
DROP FUNCTION public.op_tournament_get_corrections_v1(uuid,uuid,uuid);
DROP FUNCTION public.op_tournament_request_result_correction_v2(uuid,bigint,jsonb,text,uuid,uuid,uuid);
DROP FUNCTION public.op_tournament_hold_ticket_correction_v2(uuid,uuid,uuid,text,uuid,uuid,uuid,uuid);
COMMIT;
