BEGIN;
DO $$ BEGIN
 IF (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
     FROM pg_proc WHERE oid='public.assistant_journey_recent(uuid,bigint,bigint,bigint)'::regprocedure)
     IS DISTINCT FROM 'f0e6c4602c5e3d6c790bd14d0c8849335b3c908e62689859ec0e651f79d4f372'
 THEN RAISE EXCEPTION 'recent journey reader drift'; END IF;
END $$;
DROP FUNCTION public.assistant_journey_recent(uuid,bigint,bigint,bigint);
COMMIT;
