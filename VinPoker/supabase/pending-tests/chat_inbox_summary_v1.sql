\set ON_ERROR_STOP on
-- Fresh isolated DB with anon/authenticated roles only.
CREATE SCHEMA auth;
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations(version text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT current_setting('test.actor')::uuid $$;
CREATE FUNCTION public.u(n int) RETURNS uuid LANGUAGE sql AS $$ SELECT ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE TABLE direct_chats(id uuid, user_a uuid,user_b uuid,user_a_last_read_at timestamptz,user_b_last_read_at timestamptz);
CREATE TABLE direct_messages(chat_id uuid,id uuid,created_at timestamptz,sender_id uuid,kind text,content text);
CREATE TABLE chat_group_members(group_id uuid,user_id uuid,joined_at timestamptz,last_read_at timestamptz);
CREATE TABLE chat_groups(id uuid,deleted_at timestamptz);
CREATE TABLE chat_group_messages(group_id uuid,id uuid,created_at timestamptz,sender_id uuid,content text,attachment_url text,deleted_at timestamptz);
CREATE TABLE booking_chats(id uuid,player_id uuid,player_last_read_at timestamptz,club_last_read_at timestamptz,status text,archived_at timestamptz);
CREATE TABLE chat_messages(LIKE direct_messages);
DO $$ DECLARE tab text; BEGIN
 FOREACH tab IN ARRAY ARRAY['direct_chats','direct_messages','chat_groups','chat_group_members','chat_group_messages','booking_chats','chat_messages'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
  EXECUTE format('GRANT SELECT ON %I TO authenticated',tab);
  IF tab <> 'booking_chats' THEN
    EXECUTE format('CREATE POLICY fixture ON %I FOR SELECT TO authenticated USING (true)',tab);
  END IF;
 END LOOP;
END $$;
CREATE POLICY booking_scope ON booking_chats FOR SELECT TO authenticated USING (player_id=auth.uid() OR auth.uid()=u(3));
INSERT INTO direct_chats VALUES (u(10),u(1),u(2),'2026-01-01','2026-01-02'),(u(11),u(2),u(1),null,null),(u(12),u(3),u(4),null,null);
INSERT INTO direct_messages SELECT u(10),u(i),'2026-01-02',u(2),'text','busy' FROM generate_series(1,501) i;
INSERT INTO direct_messages VALUES (u(10),u(502),'2026-01-02',u(1),'text','own latest'),
 (u(11),u(1),'2025-01-01',u(2),'text','quiet'),(u(12),u(1),now(),u(3),'text','other actor');
INSERT INTO chat_groups VALUES (u(10),null),(u(20),null),(u(21),now());
INSERT INTO chat_group_members SELECT id,u(1),'2025-06-01','2025-06-02' FROM chat_groups;
INSERT INTO chat_group_messages SELECT u(10),u(i),'2026-01-02',u(2),'busy group',null,null FROM generate_series(1,700) i;
INSERT INTO chat_group_messages VALUES (u(20),u(1),'2025-07-01',u(3),'quiet group',null,null),
 (u(20),u(2),now(),u(3),'deleted',null,now()),(u(20),u(3),'2025-06-02',u(3),'read',null,null);
INSERT INTO booking_chats VALUES (u(30),u(1),null,'2026-01-01','open',null),(u(31),u(1),null,null,'open',now()),
 (u(32),u(1),null,null,'closed',null),(u(33),u(4),null,null,'open',null);
INSERT INTO chat_messages SELECT id,u(1),'2025-12-01',u(2),'image','private media path' FROM booking_chats;
\ir ../pending-migrations/20270129004838_chat_inbox_summary_v1.sql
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
RESET ROLE;
DELETE FROM chat_group_members WHERE group_id=u(10);
SET ROLE authenticated;
DO $$ BEGIN
 IF chat_inbox_summary_v1(true)::text LIKE '%busy group%' THEN RAISE EXCEPTION 'membership revoked'; END IF;
 PERFORM set_config('test.actor',u(3)::text,true);
 IF (SELECT array_agg(m->>'id') FROM jsonb_array_elements(chat_inbox_summary_v1(false)->'threads') m WHERE m->>'space'='booking') IS DISTINCT FROM ARRAY[u(33)::text]
 THEN RAISE EXCEPTION 'club read marker'; END IF;
END $$;
RESET ROLE;
\ir ../pending-migrations/ROLLBACK_20270129004838_chat_inbox_summary_v1.sql
DO $$ BEGIN IF to_regprocedure('public.chat_inbox_summary_v1(boolean)') IS NOT NULL THEN RAISE EXCEPTION 'rollback'; END IF; END $$;
