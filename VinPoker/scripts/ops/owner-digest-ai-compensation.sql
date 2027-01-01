-- HOLD: reviewed compensation only. Never delete accepted narratives, request
-- identities, events, source reports or financial history. Production execution
-- requires the exact approved target/package; this file is not an auto migration.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $guard$
DECLARE v_signature text; v_digest text;
BEGIN
  IF current_user<>'postgres' THEN RAISE EXCEPTION 'digest_ai_compensation_reviewed_owner_required'; END IF;
  FOR v_signature,v_digest IN SELECT * FROM (VALUES
    ('public.begin_owner_daily_digest_ai_v1(uuid,text,text,uuid)','9dcbae31d2609149a308d3f84e9573ff'),
    ('public.finish_owner_daily_digest_ai_v1(uuid,uuid,uuid,jsonb,jsonb,text)','af0185da633d41c69f7ac712edf9d1e3'),
    ('public.get_owner_daily_digest_ai_v1(uuid,text)','a059ab8611c538e9c5a6e6f2bb42a812')
  ) f(signature,digest) LOOP
    IF md5(replace(pg_get_functiondef(v_signature::regprocedure),chr(13),'')) IS DISTINCT FROM v_digest
      OR (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid=v_signature::regprocedure)<>'postgres'
    THEN RAISE EXCEPTION 'digest_ai_compensation_target_drift: %',v_signature; END IF;
  END LOOP;
END;
$guard$;
REVOKE ALL ON FUNCTION public.begin_owner_daily_digest_ai_v1(uuid,text,text,uuid),
  public.get_owner_daily_digest_ai_v1(uuid,text),
  public.finish_owner_daily_digest_ai_v1(uuid,uuid,uuid,jsonb,jsonb,text)
  FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
