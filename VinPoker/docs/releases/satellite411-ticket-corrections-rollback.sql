-- CRITICAL411 API rollback after owner-approved UI revert/disable.
-- Retain private correction control proofs, RLS/frozen trigger, original held requests,
-- canonical compensating movements and all ticket/registration/entry/seat/receipt/arrival history.
-- Restoring these APIs over the retained receipt table requires a new forward migration.
BEGIN;
DO $pins$ DECLARE p record;BEGIN FOR p IN SELECT * FROM(VALUES ('public.op_satellite_get_correction_queue_v1(uuid,uuid,integer)','f70e675dd5c66bd4abd9be98ef9064f6'),('public.op_satellite_resolve_correction_v1(text,jsonb,uuid,text,uuid,uuid)','11ad83ee642b1884d63eaaebe6c7170e'),('online_tournament_private.correction_payload_v1(text,jsonb)','75d57f76b61c266d7d8779579dc22bfa'),('online_tournament_private.correction_actor_v1(uuid,uuid,uuid,boolean)','a37cbb51af0a4cc4192740e0f5af02ff'),('online_tournament_private.correction_parent_proof_v1(text,jsonb,uuid,uuid)','05fb8534be46893cab69aac25cd6c5f3'),('online_tournament_private.correction_control_proof_v1(text,jsonb,uuid,uuid,uuid)','8adac88cc1b3ebe9d2ca786957b22a9b'))x(sig,digest)LOOP IF to_regprocedure(p.sig)IS NULL OR md5(pg_get_functiondef(to_regprocedure(p.sig)))IS DISTINCT FROM p.digest THEN RAISE EXCEPTION 'tournament411_rollback_source_drift';END IF;END LOOP;END $pins$;
DROP FUNCTION public.op_satellite_get_correction_queue_v1(uuid,uuid,integer);
DROP FUNCTION public.op_satellite_resolve_correction_v1(text,jsonb,uuid,text,uuid,uuid);
DROP FUNCTION online_tournament_private.correction_payload_v1(text,jsonb);
DROP FUNCTION online_tournament_private.correction_actor_v1(uuid,uuid,uuid,boolean);
DROP FUNCTION online_tournament_private.correction_parent_proof_v1(text,jsonb,uuid,uuid);
DROP FUNCTION online_tournament_private.correction_control_proof_v1(text,jsonb,uuid,uuid,uuid);
COMMIT;
