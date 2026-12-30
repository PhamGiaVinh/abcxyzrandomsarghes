\set ON_ERROR_STOP on
-- Disposable PostgreSQL 17 only. Reuse actual storage migration 207.
DO $$ BEGIN
 IF current_database()<>'test_media_links' OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
 THEN RAISE EXCEPTION 'local fixture only'; END IF;
 IF to_regrole('postgres') IS NULL THEN CREATE ROLE postgres NOLOGIN; END IF;
 IF to_regrole('authenticated') IS NULL THEN CREATE ROLE authenticated; END IF;
 IF to_regrole('anon') IS NULL THEN CREATE ROLE anon; END IF;
 IF to_regrole('service_role') IS NULL THEN CREATE ROLE service_role; END IF;
END $$;
GRANT CREATE ON SCHEMA public TO postgres;
CREATE SCHEMA private AUTHORIZATION postgres;
CREATE SCHEMA auth AUTHORIZATION postgres;
CREATE SCHEMA storage AUTHORIZATION postgres;
CREATE SCHEMA supabase_migrations AUTHORIZATION postgres;
SET ROLE postgres;
CREATE TABLE supabase_migrations.schema_migrations(version text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT current_setting('test.actor')::uuid $$;
CREATE FUNCTION u(int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT lpad($1::text,32,'0')::uuid $$;
CREATE TABLE storage.objects(bucket_id text,name text,PRIMARY KEY(bucket_id,name));
CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit int);
CREATE FUNCTION storage.foldername(text) RETURNS text[] LANGUAGE sql AS $$ SELECT string_to_array($1,'/') $$;
CREATE TABLE direct_chats(id uuid PRIMARY KEY,user_a uuid,user_b uuid);
CREATE TABLE direct_messages(chat_id uuid,sender_id uuid,kind text,content text);
CREATE TABLE chat_groups(id uuid PRIMARY KEY,deleted_at timestamptz);
CREATE TABLE chat_group_members(group_id uuid,user_id uuid);
CREATE TABLE chat_group_messages(group_id uuid,sender_id uuid,attachment_url text,deleted_at timestamptz);
CREATE FUNCTION is_group_member(actor uuid,target uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT FROM public.chat_group_members WHERE group_id=target AND user_id=actor) $$;
GRANT USAGE ON SCHEMA auth,storage,private TO authenticated;
GRANT SELECT,INSERT ON storage.objects TO authenticated;
GRANT SELECT ON direct_chats,direct_messages,chat_groups,chat_group_messages TO authenticated;
GRANT UPDATE ON chat_group_messages TO authenticated;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE direct_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_group_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY dm_read ON direct_messages FOR SELECT TO authenticated
 USING(EXISTS(SELECT FROM direct_chats WHERE id=chat_id AND auth.uid() IN (user_a,user_b)));
CREATE POLICY group_read ON chat_groups FOR SELECT TO authenticated USING(is_group_member(auth.uid(),id));
CREATE POLICY message_access ON chat_group_messages TO authenticated USING(is_group_member(auth.uid(),group_id));
CREATE POLICY other_attachment ON storage.objects FOR SELECT TO authenticated
 USING(bucket_id='other' OR (bucket_id='chat-private-v1' AND split_part(name,'/',2)='booking'));
\ir ../migrations/20270128000207_private_chat_attachment_bucket_v1.sql

CREATE FUNCTION path(space text,room int,filename text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT u(1)::text||'/'||space||'/'||u(room)::text||'/'||filename $$;
INSERT INTO direct_chats VALUES (u(10),u(1),u(2)),(u(11),u(1),u(3));
INSERT INTO chat_groups VALUES (u(20),NULL);
INSERT INTO chat_group_members VALUES(u(20),u(1)),(u(20),u(2));
INSERT INTO storage.objects VALUES('other','unrelated'),('chat-private-v1',path('booking',30,'ticket.jpg'));
INSERT INTO direct_messages VALUES
 (u(11),u(1),'image','private-chat:v1:'||path('dm',10,'pending.png')),
 (u(10),u(2),'image','private-chat:v1:'||path('dm',10,'pending.png')),
 (u(10),u(1),'text','private-chat:v1:'||path('dm',10,'pending.png')),
 (u(10),u(1),'image','private-chat:v1:'||path('dm',10,'sent.png'));
INSERT INTO chat_group_messages VALUES
 (u(20),u(1),'private-chat:v1:'||path('groups',20,'sent.pdf'),NULL),
 (u(20),u(2),'private-chat:v1:'||path('groups',20,'pending.pdf'),NULL);
SET ROLE authenticated;
SELECT set_config('test.actor',u(1)::text,false);
INSERT INTO storage.objects VALUES
 ('chat-private-v1',path('dm',10,'pending.png')),('chat-private-v1',path('dm',10,'sent.png')),
 ('chat-private-v1',path('groups',20,'pending.pdf')),('chat-private-v1',path('groups',20,'sent.pdf'));
SET ROLE postgres;
\ir ../pending-migrations/20270129004858_chat_media_links_v1.sql
SET ROLE authenticated;
DO $$ DECLARE dummy text; BEGIN
 INSERT INTO storage.objects VALUES ('chat-private-v1',path('dm',10,'new.jpg')) RETURNING name INTO STRICT dummy;
END $$;
DO $$ BEGIN
 PERFORM set_config('test.actor',u(2)::text,true);
 IF EXISTS (SELECT FROM storage.objects WHERE name LIKE '%pending.%' OR name LIKE '%new.jpg')
 THEN RAISE EXCEPTION 'unlinked object visible'; END IF;
 IF NOT EXISTS(SELECT FROM storage.objects WHERE name=path('groups',20,'sent.pdf'))
 OR NOT EXISTS(SELECT FROM storage.objects WHERE name=path('dm',10,'sent.png'))
 OR (SELECT count(*) FROM storage.objects)<>4 THEN RAISE EXCEPTION 'history or other storage changed'; END IF;
 BEGIN
  UPDATE chat_group_messages SET attachment_url='private-chat:v1:'||path('groups',20,'pending.pdf') WHERE sender_id=u(1);
  RAISE EXCEPTION 'reassigned media';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE chat_group_messages SET deleted_at=now() WHERE sender_id=u(1);
 IF EXISTS (SELECT FROM storage.objects WHERE name LIKE '%sent.pdf') THEN RAISE EXCEPTION 'deleted message'; END IF;
 PERFORM set_config('test.actor',u(3)::text,true);
 IF (SELECT count(*) FROM storage.objects)<>2 THEN RAISE EXCEPTION 'outside member'; END IF;
END $$;
RESET ROLE;
SET ROLE postgres;
INSERT INTO direct_messages VALUES (u(10),u(1),'image','private-chat:v1:'||path('dm',10,'new.jpg'));
INSERT INTO chat_group_messages VALUES (u(20),u(1),'private-chat:v1:'||path('groups',20,'pending.pdf'),NULL);
DELETE FROM chat_group_members WHERE user_id=u(2);
SET ROLE authenticated;
SELECT set_config('test.actor',u(2)::text,false);
DO $$ BEGIN
 IF NOT EXISTS (SELECT FROM storage.objects WHERE name LIKE '%new.jpg') THEN RAISE EXCEPTION 'committed receipt'; END IF;
 IF EXISTS (SELECT FROM storage.objects WHERE name LIKE '%.pdf') THEN RAISE EXCEPTION 'removed member'; END IF;
END $$;
RESET ROLE;
