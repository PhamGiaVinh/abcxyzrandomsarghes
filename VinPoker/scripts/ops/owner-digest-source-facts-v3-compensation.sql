-- HOLD / manual reviewed target only. Stop the producer first when one exists.
-- RESTRICT is intentional: never cascade into another function or any history.
BEGIN;
DO $guard$
BEGIN
  IF current_user<>'postgres' THEN RAISE EXCEPTION 'digest_facts_compensation_actor'; END IF;
  IF md5(replace(pg_get_functiondef('private.owner_digest_source_facts_v3(uuid,date,text)'::regprocedure),chr(13),''))
      <> '383c9fc4bc2146570e530cfb488a6f1a' THEN
    RAISE EXCEPTION 'digest_facts_compensation_drift';
  END IF;
END $guard$;
DROP FUNCTION private.owner_digest_source_facts_v3(uuid,date,text) RESTRICT;
COMMIT;
