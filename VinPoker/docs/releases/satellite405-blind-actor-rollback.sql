-- Owner-approved CRITICAL rollback only after reverting/disabling the new blind UI.
-- Keep404 fixed Start admission and all blind decisions, requests, hands and history.
BEGIN;
DO $pins$ DECLARE p record;BEGIN FOR p IN SELECT * FROM(VALUES ('public.op_tournament_get_blind_placement_v2(uuid,uuid)','b8bc76fbd09eb2266d2c0b1e7677df60'),
('public.op_tournament_confirm_blind_placement_v2(uuid,bigint,bigint,bigint,bigint,integer,text,uuid,uuid)','81354316d2873eda1f19c29032993ca0'))x(sig,digest)LOOP IF to_regprocedure(p.sig)IS NULL OR md5(pg_get_functiondef(to_regprocedure(p.sig)))IS DISTINCT FROM p.digest THEN RAISE EXCEPTION 'tournament405_rollback_source_drift';END IF;END LOOP;END $pins$;
DROP FUNCTION public.op_tournament_get_blind_placement_v2(uuid,uuid);
DROP FUNCTION public.op_tournament_confirm_blind_placement_v2(uuid,bigint,bigint,bigint,bigint,integer,text,uuid,uuid);
COMMIT;
