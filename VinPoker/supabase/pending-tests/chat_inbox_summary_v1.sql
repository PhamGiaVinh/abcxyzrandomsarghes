\set ON_ERROR_STOP on
-- Disposable test_chat_inbox only, with anon/authenticated roles.
DO $$ BEGIN
 IF current_database()<>'test_chat_inbox' OR to_regclass('public.direct_chats') IS NOT NULL
 THEN RAISE EXCEPTION 'empty local fixture required'; END IF;
END $$;
CREATE SCHEMA auth;
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations(version text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT current_setting('test.actor')::uuid $$;
CREATE FUNCTION public.u(n int) RETURNS uuid LANGUAGE sql AS $$ SELECT ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE TABLE direct_chats(id uuid, user_a uuid,user_b uuid CHECK(user_a<user_b),user_a_last_read_at timestamptz NOT NULL,user_b_last_read_at timestamptz NOT NULL);
CREATE TABLE direct_messages(chat_id uuid,id uuid PRIMARY KEY,created_at timestamptz,sender_id uuid,kind text,content text);
CREATE TABLE chat_group_members(group_id uuid,user_id uuid,joined_at timestamptz,last_read_at timestamptz NOT NULL);
CREATE TABLE chat_groups(id uuid,deleted_at timestamptz);
CREATE TABLE chat_group_messages(group_id uuid,id uuid PRIMARY KEY,created_at timestamptz,sender_id uuid,content text,attachment_url text,deleted_at timestamptz);
CREATE TABLE booking_chats(id uuid,club_id uuid,player_id uuid,player_last_read_at timestamptz NOT NULL,club_last_read_at timestamptz NOT NULL,status text,archived_at timestamptz);
CREATE TABLE chat_messages(LIKE direct_messages INCLUDING INDEXES);
DO $$ DECLARE tab text; BEGIN
 FOREACH tab IN ARRAY ARRAY['direct_chats','direct_messages','chat_groups','chat_group_members','chat_group_messages','booking_chats','chat_messages'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
  EXECUTE format('GRANT SELECT ON %I TO authenticated',tab);
  IF tab IN ('chat_group_members','chat_groups','direct_chats') THEN
    EXECUTE format('CREATE POLICY fixture ON %I FOR SELECT TO authenticated USING (true)',tab);
  END IF;
 END LOOP;
END $$;
CREATE POLICY booking_scope ON booking_chats FOR SELECT TO authenticated USING (player_id=auth.uid() OR (auth.uid()=u(3) AND club_id::text=current_setting('test.club',true)));
CREATE POLICY dm_scope ON direct_messages FOR SELECT TO authenticated USING
 (EXISTS(SELECT FROM direct_chats c WHERE c.id=chat_id AND auth.uid() IN (c.user_a,c.user_b)));
CREATE POLICY group_scope ON chat_group_messages FOR SELECT TO authenticated USING
 (EXISTS(SELECT FROM chat_group_members g WHERE g.group_id=chat_group_messages.group_id AND g.user_id=auth.uid()));
CREATE POLICY booking_message_scope ON chat_messages FOR SELECT TO authenticated USING
 (EXISTS(SELECT FROM booking_chats c WHERE c.id=chat_id));
INSERT INTO direct_chats VALUES (u(10),u(1),u(2),'2026-01-01','2026-01-02'),(u(11),u(1),u(4),'2024-01-01','2024-01-01'),(u(12),u(3),u(4),'2024-01-01','2024-01-01');
INSERT INTO direct_messages SELECT u(10),u(i),'2026-01-02',u(2),'text','busy' FROM generate_series(1,501) i;
INSERT INTO direct_messages VALUES (u(10),u(502),'2026-01-02',u(1),'text','own latest'),
 (u(11),u(503),'2025-01-01',u(4),'text','quiet'),(u(12),u(504),now(),u(3),'text','other actor');
INSERT INTO chat_groups VALUES (u(10),null),(u(20),null),(u(21),now());
INSERT INTO chat_group_members SELECT id,u(1),'2025-06-01','2025-06-02' FROM chat_groups;
INSERT INTO chat_group_messages SELECT u(10),u(i),'2026-01-02',u(2),'busy group',null,null FROM generate_series(1,700) i;
INSERT INTO chat_group_messages VALUES (u(20),u(701),'2025-07-01',u(3),'quiet group',null,null),
 (u(20),u(702),now(),u(3),'deleted',null,now()),(u(20),u(703),'2025-06-02',u(3),'read',null,null);
INSERT INTO booking_chats VALUES
 (u(30),u(40),u(1),'2024-01-01','2026-01-01','open',null),
 (u(31),u(40),u(1),'2024-01-01','2024-01-01','open',now()),
 (u(32),u(40),u(1),'2024-01-01','2024-01-01','closed',null),
 (u(33),u(40),u(4),'2024-01-01','2024-01-01','open',null),
 (u(34),u(41),u(4),'2024-01-01','2024-01-01','open',null);
INSERT INTO chat_messages SELECT id,id,'2025-12-01',u(2),'image','private media path' FROM booking_chats;

-- A policy-hidden row newer than all visible messages must affect neither the
-- per-thread count nor the preview even for an actor with access to that thread.
CREATE POLICY dm_visibility ON public.direct_messages AS RESTRICTIVE FOR SELECT
 TO authenticated USING (id<>u(9901));
CREATE POLICY group_visibility ON public.chat_group_messages AS RESTRICTIVE FOR SELECT
 TO authenticated USING (id<>u(9902));
CREATE POLICY booking_visibility ON public.chat_messages AS RESTRICTIVE FOR SELECT
 TO authenticated USING (id<>u(9903));
INSERT INTO direct_messages VALUES(u(11),u(9901),'2028-01-01',u(4),'text','restricted');
INSERT INTO chat_group_messages VALUES(u(20),u(9902),'2028-01-01',u(2),'restricted',null,null);
INSERT INTO chat_messages VALUES(u(30),u(9903),'2028-01-01',u(2),'text','restricted');
\ir ../migrations/20270129004841_chat_inbox_summary_v1.sql
SET ROLE authenticated;
SELECT set_config('test.actor',u(1)::text,false);
DO $$ DECLARE x jsonb:=chat_inbox_summary_v1(true); y jsonb:=chat_inbox_summary_v1(false); BEGIN
 IF has_function_privilege('anon','public.chat_inbox_summary_v1(boolean)','EXECUTE')
  OR x::text ~ 'other actor|private media path|deleted' OR jsonb_array_length(x->'threads')<>7
  OR NOT (x->'threads' @> '[{"space":"dm","unread":501,"latest":{"content":"own latest"}},
    {"space":"dm","unread":1,"latest":{"content":"quiet"}},
    {"space":"group","unread":700,"latest":{"content":"busy group"}},
    {"space":"group","unread":1,"latest":{"content":"quiet group"}},
    {"space":"booking","unread":1,"latest":{"kind":"image","content":""}}]')
  OR jsonb_array_length(y->'threads')<>5 OR y::text LIKE '%content%'
  OR (SELECT sum((m->>'unread')::int) FROM jsonb_array_elements(y->'threads') m)<>1204
  THEN RAISE EXCEPTION 'summary mismatch'; END IF;
END $$;

DO $$ BEGIN
 IF chat_inbox_summary_v1(true)::text LIKE '%restricted%' OR
    EXISTS(SELECT FROM pg_proc WHERE oid='public.chat_inbox_summary_v1(boolean)'::regprocedure
           AND (prosecdef OR provolatile<>'s')) THEN RAISE EXCEPTION 'invoker contract'; END IF;
END $$;
RESET ROLE;
-- Reading one group on another device must leave the DM with the same UUID alone.
UPDATE chat_group_members SET last_read_at='2026-01-02' WHERE group_id=u(10) AND user_id=u(1);
UPDATE chat_group_members SET joined_at='2025-07-01' WHERE group_id=u(20) AND user_id=u(1);
SET ROLE authenticated;
DO $$ DECLARE y jsonb:=chat_inbox_summary_v1(false); BEGIN
 IF jsonb_array_length(y->'threads')<>3
    OR EXISTS(SELECT FROM jsonb_array_elements(y->'threads') m WHERE m->>'space'='group')
    OR NOT (y->'threads' @> '[{"space":"dm","unread":501}]')
 THEN RAISE EXCEPTION 'cross-space marker or rejoin cutoff'; END IF;
END $$;
RESET ROLE;
DELETE FROM chat_group_members WHERE group_id=u(10);
SET ROLE authenticated;
DO $$ BEGIN
 IF chat_inbox_summary_v1(true)::text LIKE '%busy group%' THEN RAISE EXCEPTION 'membership revoked'; END IF;
 PERFORM set_config('test.actor',u(3)::text,true);
 PERFORM set_config('test.club',u(40)::text,true);
 IF (SELECT array_agg(m->>'id') FROM jsonb_array_elements(chat_inbox_summary_v1(false)->'threads') m WHERE m->>'space'='booking') IS DISTINCT FROM ARRAY[u(33)::text]
 THEN RAISE EXCEPTION 'club read marker'; END IF;
 PERFORM set_config('test.club',u(41)::text,true);
 IF (SELECT array_agg(m->>'id') FROM jsonb_array_elements(chat_inbox_summary_v1(true)->'threads') m WHERE m->>'space'='booking') IS DISTINCT FROM ARRAY[u(34)::text]
 THEN RAISE EXCEPTION 'club reassignment'; END IF;
 PERFORM set_config('test.club','',true);
 IF EXISTS(SELECT FROM jsonb_array_elements(chat_inbox_summary_v1(true)->'threads') m WHERE m->>'space'='booking')
 THEN RAISE EXCEPTION 'club revoked'; END IF;
END $$;
RESET ROLE;
\ir ../pending-migrations/ROLLBACK_20270129004841_chat_inbox_summary_v1.sql
DO $$ BEGIN IF to_regprocedure('public.chat_inbox_summary_v1(boolean)') IS NOT NULL THEN RAISE EXCEPTION 'rollback'; END IF; END $$;
\echo PASS inbox summary, per-thread previews, counts, caller visibility, rejoin and rollback
