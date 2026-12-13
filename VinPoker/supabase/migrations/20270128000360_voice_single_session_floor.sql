-- Explicit single-session reconcile only. Automatic and bulk paths retain
-- the linked-dealer requirement. Existing runtime checks authenticate each actor.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $install$
DECLARE
  sync_fn regprocedure := 'floor_private.sync_tracker_voice_config(uuid,boolean)'::regprocedure;
  single_fn regprocedure := 'public.reconcile_tracker_voice_floor_config(uuid)'::regprocedure;
  actor_fn regprocedure := 'public._tracker_voice_assignment_context(uuid,uuid,uuid)'::regprocedure;
  definition text;
BEGIN
  IF (SELECT md5(replace(prosrc,chr(13),'')) FROM pg_proc WHERE oid=sync_fn) <> '53b28de5816c1334c045fbe490dc48e5'
    OR (SELECT md5(replace(prosrc,chr(13),'')) FROM pg_proc WHERE oid=single_fn) <> '44b89f330f0cdf2c239898d12c33b61d'
    OR (SELECT md5(replace(prosrc,chr(13),'')) FROM pg_proc WHERE oid=actor_fn) <> '5480c92beac61e54153c11ae0538ce96'
    OR has_function_privilege('authenticated',single_fn,'execute')
    OR has_function_privilege('anon',single_fn,'execute')
    OR NOT has_function_privilege('service_role',single_fn,'execute')
  THEN RAISE EXCEPTION 'voice_single_session_contract_drift'; END IF;
  definition:=replace(pg_get_functiondef(sync_fn),
    'CREATE OR REPLACE FUNCTION floor_private.sync_tracker_voice_config(',
    'CREATE FUNCTION floor_private.sync_single_voice_session(');
  IF position('CREATE FUNCTION floor_private.sync_single_voice_session(' in definition)=0
    THEN RAISE EXCEPTION 'voice_single_session_name_drift'; END IF;
  EXECUTE replace(definition,'AND dealer_row.user_id IS NOT NULL',
    'AND (dealer_row.user_id IS NOT NULL OR p_reconcile IS TRUE)');
  IF (SELECT md5(replace(prosrc,chr(13),'')) FROM pg_proc WHERE oid='floor_private.sync_single_voice_session(uuid,boolean)'::regprocedure)
    <> '2a0ff9957c1928b00403d868422a7d70' THEN RAISE EXCEPTION 'voice_single_session_copy_drift'; END IF;
  ALTER FUNCTION floor_private.sync_single_voice_session(uuid,boolean) OWNER TO postgres;
  REVOKE ALL ON FUNCTION floor_private.sync_single_voice_session(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
  EXECUTE replace(pg_get_functiondef(single_fn),'floor_private.sync_tracker_voice_config(', 'floor_private.sync_single_voice_session(');
END $install$;
COMMIT;
