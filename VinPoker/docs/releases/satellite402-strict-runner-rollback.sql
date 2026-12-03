-- CRITICAL rollback template; production execution requires the scoped owner approval.
-- First disable the controlled UI flag / stop this release's renewal clients.
-- Existing leases expire normally after 30 seconds. Preserve all receipts/history.
-- This removes only the two exact 402 APIs; existing claim v1 and game state remain.
BEGIN;
DO $pins$
DECLARE target record;
BEGIN
 FOR target IN SELECT * FROM (VALUES
  ('public.op_tournament_claim_runner_v2(uuid,uuid,bigint,bigint,bigint,text,uuid,uuid)','00487e6b4f531d2c9c5404762dc567c0'),
  ('public.op_tournament_renew_runner_v1(uuid,uuid,bigint,bigint,bigint,uuid,uuid)','4c64952631fa2243c5def19afc2b9f8c')
 )p(signature,digest) LOOP
  IF to_regprocedure(target.signature) IS NULL OR md5(pg_get_functiondef(to_regprocedure(target.signature))) IS DISTINCT FROM target.digest THEN
   RAISE EXCEPTION 'satellite402_rollback_definition_drift: %',target.signature;
  END IF;
 END LOOP;
END $pins$;
DROP FUNCTION public.op_tournament_renew_runner_v1(uuid,uuid,bigint,bigint,bigint,uuid,uuid) RESTRICT;
DROP FUNCTION public.op_tournament_claim_runner_v2(uuid,uuid,bigint,bigint,bigint,text,uuid,uuid) RESTRICT;
COMMIT;
