\set ON_ERROR_STOP on
-- Empty local database only, existing anon/authenticated roles.
DO $$ BEGIN
 IF current_database()<>'test_booking_support_image_v1' OR to_regclass('public.booking_chats') IS NOT NULL
 THEN RAISE EXCEPTION 'empty local fixture required'; END IF;
END $$;
CREATE SCHEMA auth;
CREATE SCHEMA private;
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations(version text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT current_setting('test.actor')::uuid $$;
CREATE FUNCTION public.has_role(uuid,text) RETURNS boolean LANGUAGE sql AS $$ SELECT $1='00000000-0000-4000-8000-000000000009'::uuid AND $2='super_admin' $$;
CREATE FUNCTION public.u(n int) RETURNS uuid LANGUAGE sql AS $$SELECT ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid$$;
CREATE TABLE public.clubs(id uuid primary key,owner_id uuid,name text);
CREATE TABLE public.tournaments(id uuid primary key,club_id uuid,name text);
CREATE TABLE public.staff(id uuid primary key,user_id uuid,club_id uuid,full_name text,status text,deleted_at timestamptz);
CREATE TABLE public.profiles(user_id uuid,display_name text);
CREATE TABLE public.booking_chats(id uuid primary key,club_id uuid,tournament_id uuid,player_id uuid,status text,updated_at timestamptz default now(),club_last_read_at timestamptz);
CREATE TABLE public.chat_messages(id uuid primary key default gen_random_uuid(),chat_id uuid,sender_id uuid,kind text,content text,created_at timestamptz default now());
INSERT INTO public.clubs VALUES (u(1),u(11),'A'),(u(2),u(12),'B');
INSERT INTO public.tournaments VALUES (u(21),u(1),'A1'),(u(22),u(2),'B1');
INSERT INTO public.staff VALUES (u(31),u(41),u(1),'A','active',null),(u(32),u(42),u(1),'B','active',null),(u(33),u(41),u(2),'C','active',null);
INSERT INTO public.booking_chats VALUES(u(51),u(1),u(21),u(61),'open'),(u(52),u(2),u(22),u(62),'open');
CREATE SCHEMA storage;
CREATE TABLE storage.buckets(id text, public boolean, file_size_limit int);
INSERT INTO storage.buckets VALUES ('chat-private-v1',false,10485760);
CREATE TABLE storage.objects(bucket_id text,name text UNIQUE);
ALTER TABLE tournaments ADD COLUMN deleted_at timestamptz;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE booking_chats ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY participant ON public.booking_chats FOR SELECT USING (player_id=auth.uid());
CREATE POLICY participant ON public.chat_messages FOR SELECT USING (EXISTS (SELECT FROM booking_chats WHERE id=chat_id));
CREATE POLICY booking_human_message_actor_v1 ON public.chat_messages AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(sender_id=auth.uid());
GRANT USAGE ON SCHEMA auth,private,storage TO authenticated;
GRANT SELECT ON public.tournaments,public.booking_chats,public.chat_messages TO authenticated;
GRANT SELECT,INSERT ON storage.objects TO authenticated;
\ir ../migrations/20270129004832_booking_media_v1.sql
\ir ../migrations/20270129004833_booking_support_v1.sql
\ir ../migrations/20270129004840_booking_support_image_v1.sql
CREATE TABLE direct_chats(id uuid, user_a uuid,user_b uuid,user_a_last_read_at timestamptz,user_b_last_read_at timestamptz);
CREATE TABLE direct_messages(chat_id uuid,id uuid,created_at timestamptz,sender_id uuid,kind text,content text);
CREATE TABLE chat_group_members(group_id uuid,user_id uuid,joined_at timestamptz,last_read_at timestamptz);
CREATE TABLE chat_groups(id uuid,deleted_at timestamptz);
CREATE TABLE chat_group_messages(group_id uuid,id uuid,created_at timestamptz,sender_id uuid,content text,attachment_url text,deleted_at timestamptz);
ALTER TABLE booking_chats ADD archived_at timestamptz, ADD player_last_read_at timestamptz;
DO $$ DECLARE tab text; BEGIN
 FOREACH tab IN ARRAY ARRAY['direct_chats','direct_messages','chat_groups','chat_group_members','chat_group_messages'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
  EXECUTE format('GRANT SELECT ON %I TO authenticated',tab);
 END LOOP;
END $$;
\ir ../migrations/20270129004841_chat_inbox_summary_v1.sql
\ir ../migrations/20270129004842_booking_seen_v1.sql
CREATE FUNCTION fixture_path(sender int,chat int,file int) RETURNS text LANGUAGE sql AS $$
 SELECT u(sender)::text||'/booking/'||u(chat)::text||'/'||u(file)::text||'.png'
$$;
INSERT INTO storage.objects VALUES
 ('chat-private-v1',fixture_path(61,51,71)), ('chat-private-v1',fixture_path(62,52,72)),
 ('chat-private-v1',fixture_path(61,51,73)), ('chat-private-v1',fixture_path(62,51,74)),
 ('chat-private-v1',fixture_path(61,51,75)), ('chat-private-v1','bad/booking/malformed/object.png'),
 ('other',fixture_path(61,51,76));
INSERT INTO chat_messages(id,chat_id,sender_id,kind,content) VALUES
 (u(101),u(51),u(61),'image','private-chat:v1:'||fixture_path(61,51,71)),
 (u(102),u(52),u(62),'image','private-chat:v1:'||fixture_path(62,52,72)),
 (u(104),u(51),u(61),'image','private-chat:v1:'||fixture_path(62,51,74)),
 (u(105),u(51),u(61),'text','private-chat:v1:'||fixture_path(61,51,75)),
 (u(106),u(51),u(61),'image','private-chat:v1:'||fixture_path(61,51,76)),
 (u(107),u(51),u(61),'image','https://example.invalid/legacy');
DO $$ BEGIN
 IF has_function_privilege('anon','public.booking_support_image_v1(uuid,uuid,uuid,uuid)','execute')
 THEN RAISE EXCEPTION 'unexpected anon'; END IF;
END $$;
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000011';
SELECT set_booking_agent_v1(u(1),u(31),u(41),true);
SET test.actor='00000000-0000-4000-8000-000000000041';
DO $$ DECLARE bad int; BEGIN
 IF chat_inbox_summary_v2(true)->'threads' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'support leaked into personal'; END IF;
 IF booking_support_queue_v2(u(1))#>>'{items,0,unread}' IS DISTINCT FROM '5' THEN RAISE EXCEPTION 'guest count'; END IF;
 PERFORM booking_support_image_v1(u(41),u(1),u(51),u(101));
 IF booking_support_queue_v2(u(1))#>>'{items,0,unread}' IS DISTINCT FROM '5' THEN RAISE EXCEPTION 'image lookup marked read'; END IF;
 PERFORM booking_mark_seen_v1(u(41),u(1),u(51),ARRAY[u(101)]);
 IF NOT (booking_support_queue_v2(u(1))#>'{items,0}' @> '{"state":"new","revision":0,"unread":4}')
 THEN RAISE EXCEPTION 'seen claimed request'; END IF;
 IF booking_support_image_v1(u(41),u(1),u(51),u(101)) IS DISTINCT FROM fixture_path(61,51,71)
 OR (SELECT array_agg(name) FROM storage.objects) IS DISTINCT FROM ARRAY[fixture_path(61,51,71)]
 OR EXISTS(SELECT FROM public.chat_messages)
 OR EXISTS (SELECT FROM jsonb_array_elements(booking_support_thread_v1(u(1),u(51))) m WHERE m->>'kind'='image' AND m->>'body' IS NOT NULL)
 THEN RAISE EXCEPTION 'image scope'; END IF;
 FOREACH bad IN ARRAY ARRAY[102,104,105,107] LOOP
   BEGIN PERFORM booking_support_image_v1(u(41),u(1),u(51),u(bad)); RAISE EXCEPTION 'invalid binding';
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END LOOP;
 BEGIN PERFORM booking_support_image_v1(u(41),u(2),u(52),u(102)); RAISE EXCEPTION 'cross club';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM booking_support_image_v1(u(11),u(1),u(51),u(101)); RAISE EXCEPTION 'wrong actor';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO storage.objects VALUES('chat-private-v1',fixture_path(41,51,99)); RAISE EXCEPTION 'unexpected upload';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
\ir booking_media_rehearsal.sql
UPDATE booking_chats SET status='closed' WHERE id=u(51);
SET ROLE authenticated;
DO $$ BEGIN IF EXISTS (SELECT FROM storage.objects) THEN RAISE EXCEPTION 'closed'; END IF; END $$;
RESET ROLE;
UPDATE booking_chats SET status='open' WHERE id=u(51);
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000011';
SELECT set_booking_agent_v1(u(1),u(31),u(41),false);
SET test.actor='00000000-0000-4000-8000-000000000041';
DO $$ BEGIN
 IF EXISTS (SELECT FROM storage.objects) THEN RAISE EXCEPTION 'revoked'; END IF;
 BEGIN PERFORM booking_support_image_v1(u(41),u(1),u(51),u(101)); RAISE EXCEPTION 'revoked lookup';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM private.booking_seen_v1)<>1 OR EXISTS(SELECT FROM private.booking_event_v1)
 THEN RAISE EXCEPTION 'unexpected support writes'; END IF;
END $$;
\ir ../pending-migrations/ROLLBACK_20270129004842_booking_seen_v1.sql
\ir ../pending-migrations/ROLLBACK_20270129004841_chat_inbox_summary_v1.sql
\ir ../pending-migrations/ROLLBACK_20270129004840_booking_support_image_v1.sql
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000061';
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM storage.objects WHERE name=fixture_path(61,51,71))
 THEN RAISE EXCEPTION 'participant history lost'; END IF;
END $$;
RESET ROLE;

-- Historical metadata classifications, with no real external requests.
ALTER TABLE storage.objects ADD COLUMN owner_id text;
UPDATE storage.objects SET owner_id=u(61)::text WHERE name=fixture_path(61,51,71);
INSERT INTO storage.objects(bucket_id,name,owner_id)
 SELECT 'chat-uploads',u(61)::text||'/'||u(51)::text||'/'||u(i)::text||'.jpg',u(CASE WHEN i=83 THEN 62 ELSE 61 END)::text
 FROM unnest(ARRAY[81,83]) i;
INSERT INTO chat_messages(chat_id,sender_id,kind,content)
 SELECT u(51),u(61),'image','https://fixture.invalid/storage/v1/object/public/chat-uploads/'||
 u(61)::text||'/'||u(51)::text||'/'||u(i)::text||'.jpg' FROM unnest(ARRAY[81,82,83,84,84]) i;
-- First public writer used Date.now(). It was never valid in the private bucket.
INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES
 ('chat-uploads',u(61)::text||'/'||u(51)::text||'/1770000000000.png',u(61)::text),
 ('chat-private-v1',u(61)::text||'/booking/'||u(51)::text||'/1770000000000.png',u(61)::text);
INSERT INTO chat_messages(chat_id,sender_id,kind,content) VALUES
 (u(51),u(61),'image','https://fixture.invalid/storage/v1/object/public/chat-uploads/'||u(61)::text||'/'||u(51)::text||'/1770000000000.png'),
 (u(51),u(61),'image','private-chat:v1:'||u(61)::text||'/booking/'||u(51)::text||'/1770000000000.png');
SET vbacker.booking_media_origin='https://fixture.invalid';
\ir booking_media_inventory.sql

\ir ../pending-migrations/ROLLBACK_20270129004833_booking_support_v1.sql
\ir ../pending-migrations/ROLLBACK_20270129004832_booking_media_v1.sql
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000061';
DO $$ BEGIN
 IF NOT EXISTS (SELECT FROM storage.objects WHERE name=fixture_path(61,51,71)) THEN RAISE EXCEPTION 'guest lost history'; END IF;
 PERFORM set_config('test.actor',u(41)::text,true);
 IF EXISTS (SELECT FROM storage.objects) THEN RAISE EXCEPTION 'agent retained history'; END IF;
END $$;
RESET ROLE;
\echo PASS support media, historical inventory, revocation and reverse rollback
