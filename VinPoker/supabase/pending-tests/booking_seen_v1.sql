\set ON_ERROR_STOP on
-- Empty local database only, existing anon/authenticated roles.
DO $$ BEGIN
 IF current_database()<>'test_booking_seen_v1' OR to_regclass('public.booking_chats') IS NOT NULL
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
CREATE TABLE public.chat_messages(id uuid primary key default gen_random_uuid(),chat_id uuid NOT NULL REFERENCES public.booking_chats(id) ON DELETE CASCADE,sender_id uuid,kind text NOT NULL,content text NOT NULL,created_at timestamptz default now());
INSERT INTO public.clubs VALUES (u(1),u(11),'A'),(u(2),u(12),'B');
INSERT INTO public.tournaments VALUES (u(21),u(1),'A1'),(u(22),u(2),'B1');
INSERT INTO public.staff VALUES (u(31),u(41),u(1),'A','active',null),(u(32),u(42),u(1),'B','active',null),(u(33),u(41),u(2),'C','active',null);
INSERT INTO public.booking_chats VALUES(u(51),u(1),u(21),u(61),'open'),(u(52),u(2),u(22),u(62),'open');
\ir ../migrations/20270129004833_booking_support_v1.sql
GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE TABLE direct_chats(id uuid, user_a uuid,user_b uuid,user_a_last_read_at timestamptz,user_b_last_read_at timestamptz);
CREATE TABLE direct_messages(chat_id uuid,id uuid,created_at timestamptz,sender_id uuid,kind text,content text);
CREATE TABLE chat_group_members(group_id uuid,user_id uuid,joined_at timestamptz,last_read_at timestamptz);
CREATE TABLE chat_groups(id uuid,deleted_at timestamptz);
CREATE TABLE chat_group_messages(group_id uuid,id uuid,created_at timestamptz,sender_id uuid,content text,attachment_url text,deleted_at timestamptz);
ALTER TABLE booking_chats ADD archived_at timestamptz, ADD player_last_read_at timestamptz;
DO $$ DECLARE tab text; BEGIN
 FOREACH tab IN ARRAY ARRAY['direct_chats','direct_messages','chat_groups','chat_group_members','chat_group_messages','booking_chats','chat_messages'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
  EXECUTE format('GRANT SELECT ON %I TO authenticated',tab);
  IF tab <> 'booking_chats' THEN
    EXECUTE format('CREATE POLICY fixture ON %I FOR SELECT TO authenticated USING (true)',tab);
  END IF;
 END LOOP;
END $$;
CREATE POLICY booking_scope ON booking_chats FOR SELECT TO authenticated USING (player_id=auth.uid() OR (club_id=u(1) AND auth.uid()=u(11)));
\ir ../migrations/20270129004841_chat_inbox_summary_v1.sql
\ir ../migrations/20270129004842_booking_seen_v1.sql
INSERT INTO chat_messages SELECT u(100+i),u(51),u(61),'text','guest',now() FROM generate_series(1,61) i;
INSERT INTO chat_messages VALUES (u(200),u(51),u(11),'text','club',now()),(u(201),u(52),u(62),'text','other',now());
UPDATE booking_chats SET club_last_read_at=now()+interval '1 day';
DO $$ BEGIN
 IF has_table_privilege('authenticated','private.booking_seen_v1','SELECT') THEN RAISE EXCEPTION 'direct read'; END IF;
END $$;
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000011';
SELECT public.set_booking_agent_v1(u(1),u(31),u(41),true);
SELECT public.set_booking_agent_v1(u(1),u(32),u(42),true);
SET test.actor='00000000-0000-4000-8000-000000000041';
DO $$ BEGIN
 IF (booking_support_queue_v2(u(1))#>>'{items,0,unread}')::int IS DISTINCT FROM 61 THEN RAISE EXCEPTION 'shared marker inherited'; END IF;
 PERFORM booking_mark_seen_v1(u(41),u(1),u(51),ARRAY[u(161),u(160),u(161)]);
 PERFORM booking_mark_seen_v1(u(41),u(1),u(51),ARRAY[u(161),u(160)]);
 IF booking_support_queue_v2(u(1))#>'{items,0}' @> '{"state":"new","revision":0,"unread":59}' IS NOT TRUE
 THEN RAISE EXCEPTION 'read changed workflow or retried twice'; END IF;
 IF chat_inbox_summary_v2(true)->'threads'<>'[]' THEN RAISE EXCEPTION 'support leaked into RLS inbox'; END IF;
 BEGIN PERFORM booking_mark_seen_v1(u(42),u(1),u(51),ARRAY[u(101)]); RAISE EXCEPTION 'impersonation'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM booking_mark_seen_v1(u(41),u(1),u(51),ARRAY[u(101),u(201)]); RAISE EXCEPTION 'mixed thread'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM booking_mark_seen_v1(u(41),u(2),u(52),ARRAY[u(201)]); RAISE EXCEPTION 'no grant B'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000042';
DO $$ BEGIN
 IF booking_support_queue_v2(u(1))#>'{items,0}' @> '{"unread":61,"state":"new"}' IS NOT TRUE THEN RAISE EXCEPTION 'other receptionist'; END IF;
 PERFORM booking_support_act_v1(u(1),u(51),0,'claim',u(81));
 IF booking_support_queue_v2(u(1))#>'{items,0}' @> '{"unread":61,"state":"working"}' IS NOT TRUE THEN RAISE EXCEPTION 'claim read messages'; END IF;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000011';
DO $$ BEGIN
 IF chat_inbox_summary_v2(false)#>>'{threads,0,unread}' IS DISTINCT FROM '61' THEN RAISE EXCEPTION 'navbar'; END IF;
 PERFORM booking_mark_seen_v1(u(11),u(1),u(51),ARRAY[u(101)]);
 IF chat_inbox_summary_v2(true)#>>'{threads,0,unread}' IS DISTINCT FROM '60' THEN RAISE EXCEPTION 'preview'; END IF;
 PERFORM set_booking_agent_v1(u(1),u(31),u(41),false);
END $$;
SET test.actor='00000000-0000-4000-8000-000000000041';
DO $$ BEGIN
 BEGIN PERFORM booking_mark_seen_v1(u(41),u(1),u(51),ARRAY[u(101)]); RAISE EXCEPTION 'revoked'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF booking_unread_counts_v1(u(1))<>'{}' THEN RAISE EXCEPTION 'visibility after revocation'; END IF;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000061';
DO $$ BEGIN
 IF chat_inbox_summary_v2(false)#>>'{threads,0,unread}' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'guest'; END IF;
 PERFORM booking_mark_seen_v1(u(61),u(1),u(51),ARRAY[u(200)]);
 IF chat_inbox_summary_v2(false)->'threads'<>'[]' THEN RAISE EXCEPTION 'guest read'; END IF;
END $$;
RESET ROLE;
\ir ../pending-migrations/ROLLBACK_20270129004842_booking_seen_v1.sql
DO $$ BEGIN
 IF (SELECT count(*) FROM private.booking_seen_v1_retained_4842)<>4 OR (SELECT count(*) FROM chat_messages)<>63
 OR (SELECT count(*) FROM private.booking_event_v1)<>1 THEN RAISE EXCEPTION 'rollback'; END IF;
END $$;

\ir ../pending-migrations/ROLLBACK_20270129004841_chat_inbox_summary_v1.sql
\ir ../pending-migrations/ROLLBACK_20270129004833_booking_support_v1.sql
DO $$ BEGIN
 IF EXISTS(SELECT FROM private.booking_agent_v1_retired_4833 WHERE revoked_at IS NULL)
 OR (SELECT count(*) FROM chat_messages)<>63 OR (SELECT count(*) FROM private.booking_event_v1_retired_4833)<>1
 THEN RAISE EXCEPTION 'support rollback'; END IF;
END $$;
\echo PASS individual reads, actor and club scope, reverse rollback
