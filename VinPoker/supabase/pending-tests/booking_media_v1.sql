-- Only in a new disposable local DB with authenticated and anon roles.
\set ON_ERROR_STOP on
DO $$ BEGIN
 IF current_database()<>'test_booking_media_v1' OR to_regclass('public.booking_chats') IS NOT NULL
 THEN RAISE EXCEPTION 'empty local fixture required'; END IF;
END $$;
CREATE SCHEMA auth;
CREATE SCHEMA private;
CREATE SCHEMA storage;
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations(version text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT current_setting('test.actor')::uuid $$;
CREATE TABLE storage.buckets(id text,public boolean,file_size_limit int);
INSERT INTO storage.buckets VALUES ('chat-private-v1',false,10485760);
CREATE TABLE storage.objects(bucket_id text,name text unique);
CREATE TABLE public.tournaments(id int,club_id int,deleted_at timestamptz);
CREATE TABLE public.booking_chats(id uuid,tournament_id int,club_id int,status text,player_id uuid,staff_id uuid);
CREATE TABLE public.chat_messages(chat_id uuid,sender_id uuid,kind text,content text);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_chats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY chat_access ON public.booking_chats FOR SELECT USING(auth.uid() IN (player_id,staff_id));
CREATE POLICY messages ON public.chat_messages USING(EXISTS(SELECT FROM public.booking_chats WHERE id=chat_id));
CREATE POLICY booking_human_message_actor_v1 ON public.chat_messages AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(sender_id=auth.uid());
GRANT USAGE ON SCHEMA auth,private,storage TO authenticated;
GRANT SELECT ON public.tournaments,public.booking_chats TO authenticated;
GRANT SELECT,INSERT ON storage.objects,public.chat_messages TO authenticated;
INSERT INTO public.tournaments VALUES (1,10,NULL);
INSERT INTO public.booking_chats VALUES ('00000000-0000-4000-8000-000000000003',1,10,'open',
 '00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002');
-- Empty history matches pre-cutover. A rollback must leave no reader or writer behind.
\ir ../migrations/20270129004832_booking_media_v1.sql
\ir ../pending-migrations/ROLLBACK_20270129004832_booking_media_v1.sql
DO $$ BEGIN
 IF to_regprocedure('private.booking_media_allowed_v1(text,boolean)') IS NOT NULL
 OR EXISTS (SELECT FROM pg_policies WHERE policyname IN ('booking_media_upload_v1','booking_media_read_v1','booking_media_message_v1'))
 THEN RAISE EXCEPTION 'empty rollback'; END IF;
END $$;
\ir ../migrations/20270129004832_booking_media_v1.sql
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000001';
DO $$
DECLARE c uuid:='00000000-0000-4000-8000-000000000003';
 p text:=auth.uid()::text||'/booking/'||c||'/00000000-0000-4000-8000-000000000004.jpg';
 bad text;
BEGIN
 FOREACH bad IN ARRAY ARRAY[replace(p,'000001/','000002/'),replace(p,'000003/','000005/'),p||'/bad',p||'.svg'] LOOP
  BEGIN
   INSERT INTO storage.objects VALUES ('chat-private-v1',bad);
   RAISE EXCEPTION 'invalid object accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END LOOP;
 INSERT INTO storage.objects VALUES ('chat-private-v1',p);
 IF EXISTS(SELECT FROM storage.objects) THEN RAISE EXCEPTION 'orphan visible'; END IF;
 BEGIN
  INSERT INTO public.chat_messages VALUES(c,auth.uid(),'image','https://example.invalid/image.jpg');
  RAISE EXCEPTION 'public URL accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO public.chat_messages VALUES(c,auth.uid(),'image','private-chat:v1:'||p);
 IF NOT EXISTS(SELECT FROM storage.objects) THEN RAISE EXCEPTION 'player denied'; END IF;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000002';
DO $$ BEGIN IF NOT EXISTS(SELECT FROM storage.objects) THEN RAISE EXCEPTION 'participant denied'; END IF; END $$;
RESET ROLE;
UPDATE public.booking_chats SET staff_id=NULL;
SET ROLE authenticated;
DO $$ BEGIN IF EXISTS(SELECT FROM storage.objects) THEN RAISE EXCEPTION 'revoked staff'; END IF; END $$;
RESET ROLE;
UPDATE public.booking_chats SET status='closed';
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000001';
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM storage.objects) THEN RAISE EXCEPTION 'lost history'; END IF;
 BEGIN
  INSERT INTO storage.objects SELECT bucket_id,replace(name,'.jpg','.png') FROM storage.objects;
  RAISE EXCEPTION 'closed chat upload';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
\ir ../pending-migrations/ROLLBACK_20270129004832_booking_media_v1.sql
SET ROLE authenticated;
DO $$ BEGIN IF NOT EXISTS(SELECT FROM storage.objects) THEN RAISE EXCEPTION 'rollback lost history'; END IF; END $$;

\echo PASS booking media empty and populated rollback
