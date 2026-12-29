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

INSERT INTO public.tournaments(id,club_id,name,live_status) VALUES
 ('59cf0000-0000-4000-8000-000000000021','59cf0000-0000-4000-8000-000000000011','Gallery A TEST','registering'),
 ('59cf0000-0000-4000-8000-000000000022','59cf0000-0000-4000-8000-000000000012','Gallery B TEST','registering');
CREATE FUNCTION pg_temp.media_path(b text,n text,r boolean) RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path='' AS $f$ SELECT floor_private.club_media_storage_path_v1(b,n,r) $f$;
SET LOCAL ROLE authenticated;
SELECT pg_temp.media_actor('59cf0000-0000-4000-8000-000000000003');
DO $paths$ BEGIN
 IF NOT pg_temp.media_path('tournament-photos','59cf0000-0000-4000-8000-000000000021/59cf0000-0000-4000-8000-000000000041.jpg',false)
 OR pg_temp.media_path('tournament-photos','59cf0000-0000-4000-8000-000000000022/59cf0000-0000-4000-8000-000000000041.jpg',false)
 OR pg_temp.media_path('tournament-photos','59cf0000-0000-4000-8000-000000000021/seat-avatars/59cf0000-0000-4000-8000-000000000041.jpg',true)
 OR pg_temp.media_path('club-media-posts','../../foreign.jpg',false)
 THEN RAISE EXCEPTION 'gallery_path_scope_broken'; END IF;
END $paths$;
SELECT pg_temp.media_deny($q$SELECT public.publish_club_gallery_photo_v1('59cf0000-0000-4000-8000-000000000021','59cf0000-0000-4000-8000-000000000051','59cf0000-0000-4000-8000-000000000021/59cf0000-0000-4000-8000-000000000041.jpg')$q$,'22023');
RESET ROLE;
INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('tournament-photos','59cf0000-0000-4000-8000-000000000021/59cf0000-0000-4000-8000-000000000041.jpg','{"mimetype":"image/jpeg","size":1024}');
SET LOCAL ROLE authenticated;
SELECT pg_temp.media_actor('59cf0000-0000-4000-8000-000000000003');
DO $receipt$ DECLARE a jsonb;b jsonb; BEGIN
 a:=public.publish_club_gallery_photo_v1('59cf0000-0000-4000-8000-000000000021','59cf0000-0000-4000-8000-000000000051','59cf0000-0000-4000-8000-000000000021/59cf0000-0000-4000-8000-000000000041.jpg');
 b:=public.publish_club_gallery_photo_v1('59cf0000-0000-4000-8000-000000000021','59cf0000-0000-4000-8000-000000000051','59cf0000-0000-4000-8000-000000000021/59cf0000-0000-4000-8000-000000000041.jpg');
 IF a IS DISTINCT FROM b OR a->>'id'<>'59cf0000-0000-4000-8000-000000000051' OR pg_temp.media_path('tournament-photos',a->>'storage_path',true) THEN RAISE EXCEPTION 'gallery_receipt_or_retention_broken'; END IF;
END $receipt$;
SELECT pg_temp.media_actor('59cf0000-0000-4000-8000-000000000004');
SELECT pg_temp.media_deny($q$SELECT public.remove_club_gallery_photo_v1('59cf0000-0000-4000-8000-000000000022','59cf0000-0000-4000-8000-000000000051','59cf0000-0000-4000-8000-000000000022/59cf0000-0000-4000-8000-000000000041.jpg')$q$,'22023');
SELECT pg_temp.media_actor('59cf0000-0000-4000-8000-000000000005');
DO $floor$ BEGIN
 IF NOT pg_temp.media_path('tournament-photos','59cf0000-0000-4000-8000-000000000021/59cf0000-0000-4000-8000-000000000042.jpg',false)
 OR pg_temp.media_path('club-media-posts','59cf0000-0000-4000-8000-000000000011/59cf0000-0000-4000-8000-000000000061/59cf0000-0000-4000-8000-000000000042.jpg',false)
 OR NOT public.can_upload_seat_avatar('59cf0000-0000-4000-8000-000000000021/seat-avatars/59cf0000-0000-4000-8000-000000000041.jpg',auth.uid())
 THEN RAISE EXCEPTION 'floor_gallery_tracker_boundary_broken'; END IF;
END $floor$;
SET LOCAL ROLE anon;
DO $public$ BEGIN
 IF (SELECT count(*) FROM public.tournament_photos WHERE tournament_id='59cf0000-0000-4000-8000-000000000021')<>1 THEN RAISE EXCEPTION 'public_gallery_missing'; END IF;
END $public$;
RESET ROLE;
DELETE FROM public.club_media WHERE club_id='59cf0000-0000-4000-8000-000000000011' AND user_id='59cf0000-0000-4000-8000-000000000004';
SET LOCAL ROLE authenticated;
SELECT pg_temp.media_actor('59cf0000-0000-4000-8000-000000000004');
SELECT pg_temp.media_deny($q$SELECT public.remove_club_gallery_photo_v1('59cf0000-0000-4000-8000-000000000021','59cf0000-0000-4000-8000-000000000051','59cf0000-0000-4000-8000-000000000021/59cf0000-0000-4000-8000-000000000041.jpg')$q$);
SELECT pg_temp.media_actor('59cf0000-0000-4000-8000-000000000003');
DO $remove$ DECLARE a jsonb;b jsonb; BEGIN
 a:=public.remove_club_gallery_photo_v1('59cf0000-0000-4000-8000-000000000021','59cf0000-0000-4000-8000-000000000051','59cf0000-0000-4000-8000-000000000021/59cf0000-0000-4000-8000-000000000041.jpg');
 b:=public.remove_club_gallery_photo_v1('59cf0000-0000-4000-8000-000000000021','59cf0000-0000-4000-8000-000000000051','59cf0000-0000-4000-8000-000000000021/59cf0000-0000-4000-8000-000000000041.jpg');
 IF a IS DISTINCT FROM b OR a->>'removed'<>'true' OR NOT pg_temp.media_path('tournament-photos',a->>'storage_path',true) THEN RAISE EXCEPTION 'gallery_removal_receipt_broken'; END IF;
END $remove$;
RESET ROLE;
INSERT INTO storage.objects(bucket_id,name,metadata)
 SELECT 'tournament-photos','59cf0000-0000-4000-8000-000000000021/59cf0000-0000-4000-8000-'||lpad(n::text,12,'0')||'.png','{"mimetype":"image/png","size":68}'::jsonb FROM generate_series(700,800)n;
INSERT INTO public.tournament_photos(id,tournament_id,storage_path,uploaded_by)
 SELECT ('59cf0000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'59cf0000-0000-4000-8000-000000000021',
 '59cf0000-0000-4000-8000-000000000021/59cf0000-0000-4000-8000-'||lpad(n::text,12,'0')||'.png','59cf0000-0000-4000-8000-000000000003' FROM generate_series(700,799)n;
SET LOCAL ROLE authenticated;
SELECT pg_temp.media_actor('59cf0000-0000-4000-8000-000000000003');
SELECT pg_temp.media_deny($q$SELECT public.publish_club_gallery_photo_v1('59cf0000-0000-4000-8000-000000000021','59cf0000-0000-4000-8000-000000000800','59cf0000-0000-4000-8000-000000000021/59cf0000-0000-4000-8000-000000000800.png')$q$,'22023');
DO $capacity$ DECLARE first jsonb;again jsonb; BEGIN
 IF (SELECT count(*) FROM public.tournament_photos WHERE tournament_id='59cf0000-0000-4000-8000-000000000021')<>100 THEN RAISE EXCEPTION 'gallery_over_capacity'; END IF;
 PERFORM public.remove_club_gallery_photo_v1('59cf0000-0000-4000-8000-000000000021','59cf0000-0000-4000-8000-000000000700','59cf0000-0000-4000-8000-000000000021/59cf0000-0000-4000-8000-000000000700.png');
 first:=public.publish_club_gallery_photo_v1('59cf0000-0000-4000-8000-000000000021','59cf0000-0000-4000-8000-000000000800','59cf0000-0000-4000-8000-000000000021/59cf0000-0000-4000-8000-000000000800.png');
 again:=public.publish_club_gallery_photo_v1('59cf0000-0000-4000-8000-000000000021','59cf0000-0000-4000-8000-000000000800','59cf0000-0000-4000-8000-000000000021/59cf0000-0000-4000-8000-000000000800.png');
 IF first IS DISTINCT FROM again OR (SELECT count(*) FROM public.tournament_photos WHERE tournament_id='59cf0000-0000-4000-8000-000000000021')<>100 THEN RAISE EXCEPTION 'gallery_capacity_retry_broken'; END IF;
END $capacity$;
ROLLBACK;
\echo CLUB_MEDIA_GALLERY_NATIVE_PASS
