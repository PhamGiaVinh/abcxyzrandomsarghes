-- After 4846, distinguish namesake flights using the tournament label.
-- Only the scoped flights projection changes. Preserve the reader ACL and financial rules.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $patch$
DECLARE
  reader constant regprocedure:='public.get_flight_entry_detail_v1(uuid,uuid,uuid,uuid,text,timestamptz,uuid)'::regprocedure;
  original constant text:=$q$SELECT id,name FROM public.tournaments$q$;
  revised constant text:=$q$SELECT id,
          CASE WHEN count(*) OVER (PARTITION BY lower(btrim(name))) > 1
                    AND nullif(btrim(flight_label),'') IS NOT NULL
               THEN name || ' · Flight ' || btrim(flight_label)
               ELSE name END AS name
     FROM public.tournaments$q$;
  definition text;
  fingerprint text;
BEGIN
  IF EXISTS (SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004871')
    THEN RAISE EXCEPTION 'flight_labels_version'; END IF;
  SELECT pg_get_functiondef(oid),encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
    INTO STRICT definition,fingerprint FROM pg_proc
    WHERE oid=reader AND proowner='postgres'::regrole AND prosecdef AND provolatile='s';
  IF fingerprint IS DISTINCT FROM '15e662a992c935f30bd97ec1240be4e79194580928553def3e55de493692927c'
    THEN RAISE EXCEPTION 'flight_labels_reader_drift'; END IF;
  EXECUTE replace(replace(definition,chr(13),''),replace(original,chr(13),''),replace(revised,chr(13),''));
  SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
    INTO STRICT fingerprint FROM pg_proc WHERE oid=reader;
  IF fingerprint IS DISTINCT FROM '6b8b92813ef96bcc9b4873ab422099313c87cd99a2048ca0e88002e793e925a1'
    THEN RAISE EXCEPTION 'flight_labels_install'; END IF;
END $patch$;
COMMIT;
