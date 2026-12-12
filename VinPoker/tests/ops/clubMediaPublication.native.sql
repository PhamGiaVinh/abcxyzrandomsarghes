\set ON_ERROR_STOP on
-- Public RPC + actual RLS seams. Every synthetic fixture rolls back.
BEGIN;
DO $local$ BEGIN
 IF current_database() NOT IN ('vinpoker_media_club_v1_20261130','vinpoker_media_club_replay_v1_20261130')
 OR current_setting('port')<>'5548'
 OR current_setting('data_directory') NOT LIKE '/tmp/vinpoker-%' THEN
  RAISE EXCEPTION 'owned_media_test_database_required';
 END IF;
END $local$;

-- First behavior: a signed-in identity with no club authority has no workspace.
SELECT set_config('request.jwt.claim.sub','59cf0000-0000-4000-8000-000000000099',true);
SELECT set_config('request.jwt.claims','{"sub":"59cf0000-0000-4000-8000-000000000099","role":"authenticated"}',true);
SET LOCAL ROLE authenticated;
DO $empty$ DECLARE result jsonb; BEGIN
 result:=public.get_my_club_media_scope_v1();
 IF result->>'version'<>'1' OR result->'clubs'<>'[]'::jsonb THEN
  RAISE EXCEPTION 'unassigned_actor_received_media_authority'; END IF;
END $empty$;
RESET ROLE;

INSERT INTO auth.users(id,email,raw_user_meta_data)
 SELECT ('59cf0000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
 'media-native-'||n||'@example.test','{}'::jsonb FROM generate_series(1,7) n;
INSERT INTO public.clubs(id,name,owner_id,region,status) VALUES
 ('59cf0000-0000-4000-8000-000000000011','Media native A TEST','59cf0000-0000-4000-8000-000000000001','TEST','approved'),
 ('59cf0000-0000-4000-8000-000000000012','Media native B TEST','59cf0000-0000-4000-8000-000000000002','TEST','approved'),
 ('59cf0000-0000-4000-8000-000000000013','Media pending TEST','59cf0000-0000-4000-8000-000000000007','TEST','pending');
INSERT INTO public.club_media(club_id,user_id,granted_by) VALUES
 ('59cf0000-0000-4000-8000-000000000011','59cf0000-0000-4000-8000-000000000003','59cf0000-0000-4000-8000-000000000001'),
 ('59cf0000-0000-4000-8000-000000000011','59cf0000-0000-4000-8000-000000000004','59cf0000-0000-4000-8000-000000000001'),
 ('59cf0000-0000-4000-8000-000000000012','59cf0000-0000-4000-8000-000000000004','59cf0000-0000-4000-8000-000000000002'),
 ('59cf0000-0000-4000-8000-000000000013','59cf0000-0000-4000-8000-000000000003','59cf0000-0000-4000-8000-000000000007');
INSERT INTO public.club_floors(club_id,user_id,granted_by) VALUES
 ('59cf0000-0000-4000-8000-000000000011','59cf0000-0000-4000-8000-000000000005','59cf0000-0000-4000-8000-000000000001');
INSERT INTO public.user_roles(user_id,role) VALUES
 ('59cf0000-0000-4000-8000-000000000006','media');

CREATE TEMP TABLE media_untouched_before AS
 SELECT md5(coalesce(jsonb_agg(row ORDER BY row::text)::text,'')) AS hash FROM (
 SELECT to_jsonb(x) row FROM public.staff_salary_runs x
 UNION ALL SELECT to_jsonb(x) FROM public.payment_records x
 UNION ALL SELECT to_jsonb(x) FROM public.news_posts x) s;

CREATE FUNCTION pg_temp.media_actor(actor uuid) RETURNS void LANGUAGE plpgsql AS $fn$
BEGIN
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
END $fn$;
CREATE FUNCTION pg_temp.media_deny(command text,expected text DEFAULT '42501') RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE denied boolean:=false;
BEGIN
 BEGIN EXECUTE command;
 EXCEPTION WHEN OTHERS THEN
  IF SQLSTATE<>expected THEN RAISE; END IF;
  denied:=true;
 END;
 IF NOT denied THEN RAISE EXCEPTION 'unauthorized_media_action_succeeded: %',command; END IF;
END $fn$;

SET LOCAL ROLE authenticated;
SELECT pg_temp.media_actor('59cf0000-0000-4000-8000-000000000003');
DO $publish$ DECLARE first jsonb; again jsonb; scope jsonb; BEGIN
 scope:=public.get_my_club_media_scope_v1();
 IF jsonb_array_length(scope->'clubs')<>1 OR scope->'clubs'->0->>'club_id'<>'59cf0000-0000-4000-8000-000000000011'
 OR scope->'clubs'->0->>'can_publish'<>'true' THEN RAISE EXCEPTION 'media_club_scope_wrong'; END IF;
 first:=public.publish_club_media_post_v1('59cf0000-0000-4000-8000-000000000011','59cf0000-0000-4000-8000-000000000031','Bài CLB A','Nội dung công khai A',ARRAY[]::text[]);
 again:=public.publish_club_media_post_v1('59cf0000-0000-4000-8000-000000000011','59cf0000-0000-4000-8000-000000000031','Bài CLB A','Nội dung công khai A',ARRAY[]::text[]);
 IF first IS DISTINCT FROM again OR first->>'club_id'<>'59cf0000-0000-4000-8000-000000000011'
 OR first->>'title'<>'Bài CLB A' OR first->>'published_at' IS NULL THEN RAISE EXCEPTION 'publication_receipt_not_durable'; END IF;
END $publish$;
SELECT pg_temp.media_deny($q$SELECT public.publish_club_media_post_v1('59cf0000-0000-4000-8000-000000000012','59cf0000-0000-4000-8000-000000000032','Foreign','Denied',ARRAY[]::text[])$q$);
SELECT pg_temp.media_deny($q$SELECT public.publish_club_media_post_v1('59cf0000-0000-4000-8000-000000000013','59cf0000-0000-4000-8000-000000000043','Pending','Not public',ARRAY[]::text[])$q$);
SELECT pg_temp.media_deny($q$SELECT public.publish_club_media_post_v1('59cf0000-0000-4000-8000-000000000011','59cf0000-0000-4000-8000-000000000031','Changed','Changed',ARRAY[]::text[])$q$,'22023');
SELECT pg_temp.media_deny($q$INSERT INTO public.club_media_posts(id,club_id,title,body) VALUES('59cf0000-0000-4000-8000-000000000039','59cf0000-0000-4000-8000-000000000011','Raw','Denied')$q$);
SELECT pg_temp.media_deny($q$INSERT INTO public.club_media(club_id,user_id,granted_by) VALUES('59cf0000-0000-4000-8000-000000000012','59cf0000-0000-4000-8000-000000000003','59cf0000-0000-4000-8000-000000000003')$q$);

-- Global Media alone must not become authority over every club.
SELECT pg_temp.media_actor('59cf0000-0000-4000-8000-000000000006');
SELECT pg_temp.media_deny($q$SELECT public.publish_club_media_post_v1('59cf0000-0000-4000-8000-000000000011','59cf0000-0000-4000-8000-000000000034','Global','Denied',ARRAY[]::text[])$q$);
SELECT pg_temp.media_deny($q$UPDATE public.clubs SET owner_id='59cf0000-0000-4000-8000-000000000006' WHERE id='59cf0000-0000-4000-8000-000000000011'$q$);

-- Floor keeps gallery authority but is not implicitly a club publisher.
SELECT pg_temp.media_actor('59cf0000-0000-4000-8000-000000000005');
DO $floor$ DECLARE scope jsonb; BEGIN
 scope:=public.get_my_club_media_scope_v1();
 IF scope->'clubs'->0->>'can_photos'<>'true' OR scope->'clubs'->0->>'can_publish'<>'false'
 THEN RAISE EXCEPTION 'floor_media_privileges_mixed'; END IF;
END $floor$;
SELECT pg_temp.media_deny($q$SELECT public.publish_club_media_post_v1('59cf0000-0000-4000-8000-000000000011','59cf0000-0000-4000-8000-000000000035','Floor','Denied',ARRAY[]::text[])$q$);

-- Even an actor authorized in both clubs cannot relabel the saved object.
SELECT pg_temp.media_actor('59cf0000-0000-4000-8000-000000000004');
SELECT pg_temp.media_deny($q$SELECT public.publish_club_media_post_v1('59cf0000-0000-4000-8000-000000000012','59cf0000-0000-4000-8000-000000000031','Bài CLB A','Nội dung công khai A',ARRAY[]::text[])$q$);
SELECT public.publish_club_media_post_v1('59cf0000-0000-4000-8000-000000000012','59cf0000-0000-4000-8000-000000000033','Bài CLB B','Nội dung công khai B',ARRAY[]::text[]);
RESET ROLE;
DELETE FROM public.club_media WHERE club_id='59cf0000-0000-4000-8000-000000000011' AND user_id='59cf0000-0000-4000-8000-000000000004';
SET LOCAL ROLE authenticated;
SELECT pg_temp.media_actor('59cf0000-0000-4000-8000-000000000004');
SELECT pg_temp.media_deny($q$SELECT public.publish_club_media_post_v1('59cf0000-0000-4000-8000-000000000011','59cf0000-0000-4000-8000-000000000036','Revoked','Denied',ARRAY[]::text[])$q$);
SELECT public.publish_club_media_post_v1('59cf0000-0000-4000-8000-000000000012','59cf0000-0000-4000-8000-000000000037','B còn quyền','Được phép',ARRAY[]::text[]);

SET LOCAL ROLE anon;
DO $public$ DECLARE a jsonb; b jsonb; BEGIN
 a:=public.get_club_media_posts_v1('59cf0000-0000-4000-8000-000000000011',20);
 b:=public.get_club_media_posts_v1('59cf0000-0000-4000-8000-000000000012',20);
 IF jsonb_array_length(a->'posts')<>1 OR jsonb_array_length(b->'posts')<>2
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(a->'posts') x WHERE x->>'club_id'<>'59cf0000-0000-4000-8000-000000000011')
 THEN RAISE EXCEPTION 'public_club_posts_scope_wrong'; END IF;
END $public$;
SELECT pg_temp.media_deny($q$SELECT public.publish_club_media_post_v1('59cf0000-0000-4000-8000-000000000011','59cf0000-0000-4000-8000-000000000038','Anon','Denied',ARRAY[]::text[])$q$);
RESET ROLE;
DO $unchanged$ DECLARE actual text; BEGIN
 IF (SELECT count(*) FROM public.club_media_posts WHERE club_id IN ('59cf0000-0000-4000-8000-000000000011','59cf0000-0000-4000-8000-000000000012'))<>3 THEN RAISE EXCEPTION 'duplicate_or_foreign_publication'; END IF;
 SELECT md5(coalesce(jsonb_agg(row ORDER BY row::text)::text,'')) INTO actual FROM (
 SELECT to_jsonb(x) row FROM public.staff_salary_runs x
 UNION ALL SELECT to_jsonb(x) FROM public.payment_records x
 UNION ALL SELECT to_jsonb(x) FROM public.news_posts x) s;
 IF actual IS DISTINCT FROM (SELECT hash FROM media_untouched_before) THEN RAISE EXCEPTION 'unrelated_ledger_or_global_news_changed'; END IF;
END $unchanged$;
ROLLBACK;
\echo CLUB_MEDIA_PUBLICATION_NATIVE_PASS
