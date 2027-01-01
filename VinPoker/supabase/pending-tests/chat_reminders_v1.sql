\set ON_ERROR_STOP on
-- Fresh isolated DB with anon/authenticated roles only.
DO $$ BEGIN
 IF current_database() <> 'test_chat_reminders_v1' OR to_regclass('public.direct_messages') IS NOT NULL
 THEN RAISE EXCEPTION 'empty local fixture required'; END IF;
END $$;
CREATE SCHEMA auth;
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations(version text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT current_setting('test.actor')::uuid $$;
CREATE FUNCTION public.u(n int) RETURNS uuid LANGUAGE sql AS $$ SELECT ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE TABLE direct_chats(id uuid, user_a uuid,user_b uuid,user_a_last_read_at timestamptz,user_b_last_read_at timestamptz);
CREATE TABLE chat_group_members(group_id uuid,user_id uuid,joined_at timestamptz,last_read_at timestamptz);
CREATE TABLE chat_groups(id uuid,deleted_at timestamptz);
CREATE TABLE booking_chats(id uuid,player_id uuid,player_last_read_at timestamptz,club_last_read_at timestamptz,status text,archived_at timestamptz);
DO $$ DECLARE tab text; BEGIN
 FOREACH tab IN ARRAY ARRAY['direct_chats','chat_groups','chat_group_members','booking_chats'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
  EXECUTE format('GRANT SELECT ON %I TO authenticated',tab);
  IF tab <> 'booking_chats' THEN
    EXECUTE format('CREATE POLICY fixture ON %I FOR SELECT TO authenticated USING (true)',tab);
  END IF;
 END LOOP;
END $$;
CREATE POLICY booking_scope ON booking_chats FOR SELECT TO authenticated USING (player_id=auth.uid() OR auth.uid()=u(3));
INSERT INTO direct_chats VALUES (u(10),u(1),u(2),'2026-01-01','2026-01-02'),(u(11),u(2),u(1),null,null),(u(12),u(3),u(4),null,null);
INSERT INTO chat_groups VALUES (u(10),null),(u(21),now());
INSERT INTO chat_group_members SELECT id,u(1),'2025-06-01',null FROM chat_groups;
INSERT INTO booking_chats VALUES (u(10),u(1),null,null,'open',null),(u(30),u(4),null,null,'open',null);
\ir ../migrations/20270129004849_chat_reminders_v1.sql
\ir ../pending-migrations/ROLLBACK_20270129004849_chat_reminders_v1.sql
\ir ../migrations/20270129004849_chat_reminders_v1.sql
SET ROLE authenticated;
SELECT set_config('test.actor',u(1)::text,false);
DO $$ BEGIN
 PERFORM chat_reminders_v1(u(1),'dm',u(10),true);
 PERFORM chat_reminders_v1(u(1),'dm',u(10),true);
 PERFORM chat_reminders_v1(u(1),'group',u(10),true);
 PERFORM chat_reminders_v1(u(1),'booking',u(10),true);
 ASSERT jsonb_array_length(chat_reminders_v1(u(1)))=3;
 ASSERT (SELECT player_last_read_at IS NULL AND status='open' FROM booking_chats WHERE id=u(10));
 ASSERT (SELECT last_read_at IS NULL FROM chat_group_members WHERE group_id=u(10));
 ASSERT (SELECT user_a_last_read_at='2026-01-01' FROM direct_chats WHERE id=u(10));
 BEGIN PERFORM chat_reminders_v1(u(2),'dm',u(10),true); RAISE EXCEPTION 'actor mismatch'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM chat_reminders_v1(u(1),'dm',u(12),true); RAISE EXCEPTION 'foreign dm'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM chat_reminders_v1(u(1),'group',u(21),true); RAISE EXCEPTION 'deleted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.actor',u(3)::text,true);
 ASSERT chat_reminders_v1(u(3))='[]'::jsonb;
 BEGIN PERFORM chat_reminders_v1(u(3),'booking',u(30),true); RAISE EXCEPTION 'staff'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO chat_reminder_marks_v1 VALUES (u(1),'dm',u(11),'epoch'); RAISE EXCEPTION 'forged'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
UPDATE chat_group_members SET joined_at='2026-01-02';
SET ROLE authenticated;
DO $$ BEGIN
 ASSERT jsonb_array_length(chat_reminders_v1(u(1)))=2;
 PERFORM chat_reminders_v1(u(1),'dm',u(10),false);
 PERFORM chat_reminders_v1(u(1),'dm',u(10),false);
 ASSERT jsonb_array_length(chat_reminders_v1(u(1)))=1;
END $$;
