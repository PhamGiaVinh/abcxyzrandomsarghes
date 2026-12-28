\i tests/assistant/knowledge.pg17.sql
RESET ROLE;
INSERT INTO auth.users(id) VALUES ('91000000-0000-4000-8000-000000000002');
\i supabase/pending-migrations/20270129000011_assistant_identity.sql
SET ROLE authenticated;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 u uuid:='91000000-0000-4000-8000-000000000001';
 v uuid:='91000000-0000-4000-8000-000000000002';
 challenge uuid; proof uuid; binding uuid;
BEGIN
 IF has_table_privilege('authenticated','public.assistant_links','SELECT')
 OR has_function_privilege('authenticated','public.assistant_pair(uuid,bigint,bigint,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'grants'; END IF;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 challenge:=public.assistant_link_start(a);
 SET LOCAL ROLE service_role;
 IF public.assistant_pair(b,411,81,challenge) IS NOT NULL THEN RAISE EXCEPTION 'wrong club'; END IF;
 proof:=public.assistant_pair(a,411,81,challenge);
 IF proof IS NULL OR public.assistant_pair(a,411,82,challenge) IS NOT NULL THEN RAISE EXCEPTION 'pair'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',v::text,true);
 IF public.assistant_link_confirm(a,proof) IS NOT NULL THEN RAISE EXCEPTION 'changed account'; END IF;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 binding:=public.assistant_link_confirm(a,proof);
 IF binding IS NULL OR public.assistant_link_confirm(a,proof) IS NOT NULL THEN RAISE EXCEPTION 'confirmation replay'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_link_actor(a,411,81,binding) IS DISTINCT FROM u
 OR public.assistant_link_actor(a,422,81,binding) IS NOT NULL
 OR public.assistant_link_actor(b,411,81,binding) IS NOT NULL THEN RAISE EXCEPTION 'binding'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',v::text,true);
 IF public.assistant_unlink(a,binding) THEN RAISE EXCEPTION 'foreign revoke'; END IF;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 IF public.assistant_my_link(a) IS DISTINCT FROM binding OR public.assistant_my_link(b) IS NOT NULL THEN RAISE EXCEPTION 'lookup'; END IF;
 IF NOT public.assistant_unlink(a,binding) THEN RAISE EXCEPTION 'revoke'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_link_actor(a,411,81,binding) IS NOT NULL THEN RAISE EXCEPTION 'stale'; END IF;
END $$;
SELECT 'identity passed';
SET ROLE authenticated;
SELECT public.assistant_link_start('92000000-0000-4000-8000-000000000001') AS token \gset
RESET ROLE;
UPDATE public.assistant_links SET created_at=now()-interval '6 minutes' WHERE challenge IS NOT NULL;
SET ROLE service_role;
SELECT 1/(public.assistant_pair('92000000-0000-4000-8000-000000000001',411,81,:'token') IS NULL)::int;
SELECT 'expiration passed';
