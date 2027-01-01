\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout='10s';
\ir club_expense_request_auth_fixture_v1.sql
CREATE TEMP TABLE session_context AS SELECT c.owner_id AS actor,
 pg_temp.expense_test_claims(c.owner_id) AS claims,
 (SELECT pg_temp.expense_test_claims(owner_id)->>'session_id' FROM public.clubs
   WHERE id='e1960000-0000-4000-8000-000000000090') AS foreign_session
FROM public.clubs c WHERE c.id='e1960000-0000-4000-8000-000000000010' AND c.name LIKE '%TEST%';
DO $$ BEGIN ASSERT (SELECT count(*) FROM session_context)=1; END $$;
GRANT SELECT ON session_context TO authenticated;
CREATE FUNCTION pg_temp.expect_expense_session_denied(p_claims jsonb) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE denied boolean:=false;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',coalesce(p_claims->>'sub',''),true);
 PERFORM set_config('request.jwt.claims',p_claims::text,true);
 BEGIN
  PERFORM public.list_club_expense_requests_v1('e1960000-0000-4000-8000-000000000010');
 EXCEPTION WHEN insufficient_privilege THEN
  ASSERT SQLERRM='expense_session_invalid',SQLERRM;
  denied:=true;
 END;
 ASSERT denied,'Invalid session accepted';
END $$;
REVOKE ALL ON FUNCTION pg_temp.expect_expense_session_denied(jsonb) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION pg_temp.expect_expense_session_denied(jsonb) TO authenticated;
SET LOCAL ROLE authenticated;
DO $$ DECLARE c record; r jsonb; BEGIN
 SELECT * INTO c FROM session_context;
 PERFORM set_config('request.jwt.claim.sub',c.actor::text,true);
 PERFORM set_config('request.jwt.claims',c.claims::text,true);
 r:=public.list_club_expense_requests_v1('e1960000-0000-4000-8000-000000000010');
 ASSERT (r->>'actor_id')::uuid=c.actor;
 PERFORM pg_temp.expect_expense_session_denied(c.claims-'session_id');
 PERFORM pg_temp.expect_expense_session_denied(c.claims || '{"session_id":"malformed"}'::jsonb);
 PERFORM pg_temp.expect_expense_session_denied(c.claims || jsonb_build_object('session_id',c.foreign_session));
 PERFORM pg_temp.expect_expense_session_denied(c.claims-'exp');
 PERFORM pg_temp.expect_expense_session_denied(c.claims || '{"exp":"invalid"}'::jsonb);
 PERFORM pg_temp.expect_expense_session_denied(c.claims || jsonb_build_object('exp',extract(epoch FROM clock_timestamp())::bigint-60));
 PERFORM pg_temp.expect_expense_session_denied(c.claims || '{"role":"anon"}'::jsonb);
 PERFORM pg_temp.expect_expense_session_denied(c.claims || '{"is_anonymous":true}'::jsonb);
END $$;
RESET ROLE;
CREATE TEMP TABLE saved_session_boundary AS
SELECT u.id,u.banned_until,u.deleted_at,s.id AS session_id,s.not_after
FROM session_context c JOIN auth.users u ON u.id=c.actor JOIN auth.sessions s ON s.id=(c.claims->>'session_id')::uuid;
UPDATE auth.users SET banned_until=clock_timestamp()+interval '1 hour' WHERE id=(SELECT actor FROM session_context);
SET LOCAL ROLE authenticated;
DO $$ BEGIN PERFORM pg_temp.expect_expense_session_denied((SELECT claims FROM session_context)); END $$;
RESET ROLE;
UPDATE auth.users u SET banned_until=b.banned_until FROM saved_session_boundary b WHERE u.id=b.id;
UPDATE auth.users SET deleted_at=clock_timestamp() WHERE id=(SELECT actor FROM session_context);
SET LOCAL ROLE authenticated;
DO $$ BEGIN PERFORM pg_temp.expect_expense_session_denied((SELECT claims FROM session_context)); END $$;
RESET ROLE;
UPDATE auth.users u SET deleted_at=b.deleted_at FROM saved_session_boundary b WHERE u.id=b.id;
UPDATE auth.sessions SET not_after=clock_timestamp()-interval '1 second' WHERE id=(SELECT session_id FROM saved_session_boundary);
SET LOCAL ROLE authenticated;
DO $$ BEGIN PERFORM pg_temp.expect_expense_session_denied((SELECT claims FROM session_context)); END $$;
RESET ROLE;
-- The entire guarded fixture transaction rolls back, including Auth changes.
ROLLBACK;
