\set ON_ERROR_STOP on
-- Run only on a new disposable local database.
DO $$ BEGIN
 IF current_database()<>'test_dm_block' OR inet_server_addr()<>'127.0.0.1'::inet THEN RAISE EXCEPTION 'fixture only'; END IF;
END $$;
DO $$ BEGIN
 IF to_regrole('anon') IS NULL THEN CREATE ROLE anon; END IF;
 IF to_regrole('authenticated') IS NULL THEN CREATE ROLE authenticated; END IF;
 IF to_regrole('service_role') IS NULL THEN CREATE ROLE service_role; END IF;
 IF to_regrole('postgres') IS NULL THEN CREATE ROLE postgres NOLOGIN; END IF;
END $$;
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations(version text);
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('test.actor',true)::uuid $$;
CREATE FUNCTION u(int) RETURNS uuid LANGUAGE sql AS $$ SELECT lpad($1::text,32,'0')::uuid $$;
CREATE TABLE direct_chats(id uuid PRIMARY KEY,user_a uuid,user_b uuid, created_at timestamptz,last_message_at timestamptz,user_a_last_read_at timestamptz,user_b_last_read_at timestamptz,CONSTRAINT direct_chats_pair_unique UNIQUE(user_a,user_b),CHECK(user_a<user_b));
ALTER TABLE direct_chats ENABLE ROW LEVEL SECURITY;
CREATE POLICY participant ON direct_chats FOR ALL USING (auth.uid() IN (user_a,user_b));
GRANT USAGE ON SCHEMA supabase_migrations TO postgres;
GRANT SELECT ON supabase_migrations.schema_migrations TO postgres;
GRANT CREATE ON SCHEMA public TO postgres;
GRANT TRIGGER ON direct_chats TO postgres;
SET ROLE postgres;
\ir ../migrations/20270128000151_direct_chat_participant_integrity_v1.sql
RESET ROLE;
CREATE TABLE direct_messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),chat_id uuid REFERENCES direct_chats,sender_id uuid);
GRANT INSERT,SELECT ON direct_messages TO authenticated;
GRANT UPDATE,SELECT ON direct_chats TO authenticated;
INSERT INTO direct_chats(id,user_a,user_b) VALUES(u(10),u(1),u(2)),(u(11),u(1),u(3));
INSERT INTO direct_messages(chat_id,sender_id) VALUES(u(10),u(2));
\ir ../pending-migrations/20270129004857_direct_block_v1.sql
SET ROLE authenticated;
SET test.actor='00000000-0000-0000-0000-000000000001';
DO $$
DECLARE r jsonb;
BEGIN
 BEGIN PERFORM * FROM direct_blocks_v1; RAISE EXCEPTION 'private state exposed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM set_direct_block_v1(u(2),u(10),true,0); RAISE EXCEPTION 'actor'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE direct_chats SET user_b=u(4) WHERE id=u(10); RAISE EXCEPTION 'pair changed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 r:=set_direct_block_v1(u(1),u(10),true,0);
 IF r IS DISTINCT FROM '{"blocked":true,"revision":1}'::jsonb OR r IS DISTINCT FROM set_direct_block_v1(u(1),u(10),true,0) THEN RAISE EXCEPTION 'retry'; END IF;
 BEGIN PERFORM set_direct_block_v1(u(1),u(10),false,0); RAISE EXCEPTION 'stale'; EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
 BEGIN INSERT INTO direct_messages(chat_id,sender_id) VALUES(u(10),u(1)); RAISE EXCEPTION 'outgoing'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO direct_messages(chat_id,sender_id) VALUES(u(11),u(1));
 PERFORM set_config('test.actor',u(3)::text,true);
 BEGIN PERFORM direct_block_v1(u(3),u(10)); RAISE EXCEPTION 'outsider'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.actor',u(2)::text,true);
 IF direct_block_v1(u(2),u(10)) IS DISTINCT FROM '{"blocked":false,"revision":0}'::jsonb THEN RAISE EXCEPTION 'other party exposed'; END IF;
 BEGIN INSERT INTO direct_messages(chat_id,sender_id) VALUES(u(10),u(2)); RAISE EXCEPTION 'incoming'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_direct_block_v1(u(2),u(10),true,0);
 PERFORM set_config('test.actor',u(1)::text,true);
 PERFORM set_direct_block_v1(u(1),u(10),false,1);
 BEGIN INSERT INTO direct_messages(chat_id,sender_id) VALUES(u(10),u(1)); RAISE EXCEPTION 'mutual'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.actor',u(2)::text,true);
 PERFORM set_direct_block_v1(u(2),u(10),false,1);
 INSERT INTO direct_messages(chat_id,sender_id) VALUES(u(10),u(2));
 IF (SELECT count(*) FROM direct_messages WHERE chat_id=u(10))<>2 THEN RAISE EXCEPTION 'history'; END IF;
END $$;
RESET ROLE;
