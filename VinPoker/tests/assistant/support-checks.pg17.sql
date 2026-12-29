-- Transaction-local, invoked under the caller's current test role. Never
-- export transcripts, account identifiers, or full RPC payloads.
SET LOCAL fixture.support_checks = '{}';
CREATE FUNCTION pg_temp.support_check(n integer, probe text, observed jsonb, expected jsonb)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE results jsonb:=current_setting('fixture.support_checks')::jsonb;
BEGIN
 IF results ? ('T'||n) OR observed IS DISTINCT FROM expected OR expected IS NULL
 THEN RAISE EXCEPTION 'T% % mismatch or duplicate',n,probe; END IF;
 PERFORM set_config('fixture.support_checks',
   (results||jsonb_build_object('T'||n,jsonb_build_object('probe',probe,'observed',observed)))::text,true);
END $$;
