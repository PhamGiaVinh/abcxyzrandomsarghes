\set ON_ERROR_STOP on
BEGIN;
DO $local$ BEGIN
 IF current_database() NOT IN ('vinpoker_media_club_v1_20261130','vinpoker_media_club_replay_v1_20261130') OR current_setting('port')<>'5548'
 OR current_setting('data_directory') NOT LIKE '/tmp/vinpoker-%' THEN
  RAISE EXCEPTION 'owned_club_registry_test_required'; END IF;
END $local$;
INSERT INTO auth.users(id,email,raw_user_meta_data)
 SELECT ('59ce0000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
 'club-authority-'||n||'@example.test','{}'::jsonb FROM generate_series(1,9) n;
INSERT INTO public.clubs(id,name,owner_id,region,status) VALUES
 ('59ce0000-0000-4000-8000-000000000011','Registry A TEST','59ce0000-0000-4000-8000-000000000001','TEST','approved'),
 ('59ce0000-0000-4000-8000-000000000012','Registry B TEST','59ce0000-0000-4000-8000-000000000002','TEST','approved'),
 ('59ce0000-0000-4000-8000-000000000013','Registry pending TEST','59ce0000-0000-4000-8000-000000000007','TEST','pending');
INSERT INTO public.user_roles(user_id,role) VALUES
 ('59ce0000-0000-4000-8000-000000000003','media'),
 ('59ce0000-0000-4000-8000-000000000008','super_admin');
CREATE FUNCTION pg_temp.registry_actor(actor uuid) RETURNS void LANGUAGE plpgsql AS $fn$
BEGIN
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
END $fn$;
CREATE FUNCTION pg_temp.registry_deny(command text,expected text DEFAULT '42501') RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE denied boolean:=false;
BEGIN
 BEGIN EXECUTE command; EXCEPTION WHEN OTHERS THEN
  IF SQLSTATE<>expected THEN RAISE; END IF; denied:=true;
 END;
 IF NOT denied THEN RAISE EXCEPTION 'unauthorized_registry_action_succeeded: %',command; END IF;
END $fn$;
SET LOCAL ROLE authenticated;
SELECT pg_temp.registry_actor('59ce0000-0000-4000-8000-000000000003');
SELECT pg_temp.registry_deny($q$UPDATE public.clubs SET owner_id='59ce0000-0000-4000-8000-000000000003' WHERE id='59ce0000-0000-4000-8000-000000000011'$q$);
SELECT pg_temp.registry_deny($q$UPDATE public.clubs SET status='pending' WHERE id='59ce0000-0000-4000-8000-000000000011'$q$);
-- Existing global Media content edits remain available.
UPDATE public.clubs SET name='Registry A media title TEST' WHERE id='59ce0000-0000-4000-8000-000000000011';
DO $profile$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.clubs WHERE id='59ce0000-0000-4000-8000-000000000011' AND name='Registry A media title TEST')
 THEN RAISE EXCEPTION 'legacy_media_content_update_broken'; END IF;
END $profile$;
SELECT pg_temp.registry_actor('59ce0000-0000-4000-8000-000000000007');
SELECT pg_temp.registry_deny($q$UPDATE public.clubs SET status='approved' WHERE id='59ce0000-0000-4000-8000-000000000013'$q$);
SELECT pg_temp.registry_actor('59ce0000-0000-4000-8000-000000000001');
SELECT pg_temp.registry_deny($q$UPDATE public.clubs SET owner_id='59ce0000-0000-4000-8000-000000000009' WHERE id='59ce0000-0000-4000-8000-000000000011'$q$);
UPDATE public.clubs SET name='Registry A owner title TEST' WHERE id='59ce0000-0000-4000-8000-000000000011';
SELECT pg_temp.registry_actor('59ce0000-0000-4000-8000-000000000008');
-- Real super-admin retains transfer and approval, subject to the old one-club rule.
SELECT pg_temp.registry_deny($q$UPDATE public.clubs SET owner_id='59ce0000-0000-4000-8000-000000000002' WHERE id='59ce0000-0000-4000-8000-000000000011'$q$,'23505');
UPDATE public.clubs SET owner_id='59ce0000-0000-4000-8000-000000000009',status='pending' WHERE id='59ce0000-0000-4000-8000-000000000011';
DO $admin_receipt$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.clubs WHERE id='59ce0000-0000-4000-8000-000000000011'
 AND owner_id='59ce0000-0000-4000-8000-000000000009' AND status='pending')
 THEN RAISE EXCEPTION 'super_admin_transfer_did_not_apply'; END IF;
END $admin_receipt$;
UPDATE public.clubs SET owner_id='59ce0000-0000-4000-8000-000000000001',status='approved' WHERE id='59ce0000-0000-4000-8000-000000000011';
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',true);
SELECT set_config('request.jwt.claims','{"role":"anon"}',true);
SET LOCAL ROLE anon;
DO $anon$ DECLARE changed integer; BEGIN
 UPDATE public.clubs SET owner_id='59ce0000-0000-4000-8000-000000000003' WHERE id='59ce0000-0000-4000-8000-000000000011';
 GET DIAGNOSTICS changed=ROW_COUNT;
 IF changed<>0 THEN RAISE EXCEPTION 'anonymous_ownership_change'; END IF;
END $anon$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true);
-- This cluster's legacy service_role lacks BYPASSRLS. Use a dedicated NOLOGIN
-- alias that inherits it; never alter an existing cluster role for this test.
DO $service_fixture$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='vinpoker_media_storage_admin_20261130'
 AND rolbypassrls AND NOT rolcanlogin)
 OR NOT pg_has_role('vinpoker_media_storage_admin_20261130','service_role','MEMBER')
 THEN RAISE EXCEPTION 'isolated_service_fixture_required'; END IF;
END $service_fixture$;
SET LOCAL ROLE vinpoker_media_storage_admin_20261130;
UPDATE public.clubs SET owner_id='59ce0000-0000-4000-8000-000000000009' WHERE id='59ce0000-0000-4000-8000-000000000011';
DO $service_receipt$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.clubs WHERE id='59ce0000-0000-4000-8000-000000000011'
 AND owner_id='59ce0000-0000-4000-8000-000000000009')
 THEN RAISE EXCEPTION 'service_transfer_did_not_apply'; END IF;
END $service_receipt$;
UPDATE public.clubs SET owner_id='59ce0000-0000-4000-8000-000000000001' WHERE id='59ce0000-0000-4000-8000-000000000011';
RESET ROLE;
DO $final$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.clubs WHERE id='59ce0000-0000-4000-8000-000000000011' AND owner_id='59ce0000-0000-4000-8000-000000000001' AND status='approved' AND name='Registry A owner title TEST')
 OR NOT EXISTS(SELECT 1 FROM public.clubs WHERE id='59ce0000-0000-4000-8000-000000000013' AND status='pending')
 THEN RAISE EXCEPTION 'club_registry_result_wrong'; END IF;
END $final$;
ROLLBACK;
\echo CLUB_REGISTRY_AUTHORITY_NATIVE_PASS
