-- Restores the prior provisioner. Explicitly review any issued session separately.
BEGIN;
DO $rollback$
DECLARE fn regprocedure := 'public.reconcile_tracker_voice_floor_config(uuid)'::regprocedure;
BEGIN
  EXECUTE replace(pg_get_functiondef(fn),'floor_private.sync_single_voice_session(', 'floor_private.sync_tracker_voice_config(');
  IF (SELECT md5(replace(prosrc,chr(13),'')) FROM pg_proc WHERE oid=fn)<>'44b89f330f0cdf2c239898d12c33b61d'
    THEN RAISE EXCEPTION 'voice_single_session_rollback_drift'; END IF;
END $rollback$;
DROP FUNCTION floor_private.sync_single_voice_session(uuid,boolean);
COMMIT;
