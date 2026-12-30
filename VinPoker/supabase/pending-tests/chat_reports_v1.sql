\set ON_ERROR_STOP on
-- Empty local PostgreSQL instance only. Existing anon/authenticated roles.
DO $$ BEGIN
 IF current_database()<>'test_chat_reports' OR to_regclass('public.direct_messages') IS NOT NULL
 THEN RAISE EXCEPTION 'empty local fixture required'; END IF;
END $$;
CREATE SCHEMA private;
CREATE SCHEMA auth;
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations(version text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('test.actor')::uuid $$;
CREATE FUNCTION public.u(n int) RETURNS uuid LANGUAGE sql AS $$SELECT ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid$$;
GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE TABLE public.direct_chats(id uuid primary key,user_a uuid,user_b uuid);
CREATE TABLE public.direct_messages(id uuid primary key,chat_id uuid,sender_id uuid,content text);
CREATE TABLE public.chat_groups(id uuid primary key,deleted_at timestamptz);
CREATE TABLE public.chat_group_members(group_id uuid,user_id uuid,primary key(group_id,user_id));
CREATE TABLE public.chat_group_messages(id uuid primary key,group_id uuid,sender_id uuid,deleted_at timestamptz,content text);
INSERT INTO direct_chats VALUES(u(10),u(1),u(2)),(u(11),u(2),u(3));
INSERT INTO direct_messages VALUES(u(20),u(10),u(2),'private body'),(u(21),u(10),u(1),'self'),
 (u(22),u(11),u(3),'other'),(u(23),u(10),u(2),'hidden by policy'),(u(24),u(10),u(2),'race');
INSERT INTO chat_groups VALUES(u(30),null),(u(31),now());
INSERT INTO chat_group_members VALUES(u(30),u(1)),(u(30),u(2)),(u(30),u(3)),(u(31),u(1));
INSERT INTO chat_group_messages VALUES(u(40),u(30),u(2),null,'private attachment'),
 (u(41),u(31),u(2),null,'deleted group'),(u(42),u(30),u(2),now(),'deleted message');
DO $$ DECLARE tab text; BEGIN
 FOREACH tab IN ARRAY ARRAY['direct_chats','direct_messages','chat_groups','chat_group_members','chat_group_messages'] LOOP
   EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
   EXECUTE format('GRANT SELECT ON %I TO authenticated',tab);
 END LOOP;
END $$;
-- Mirror participant and member SELECT policies from 20260501180112 and 20260515102938.
CREATE TYPE public.app_role AS ENUM ('player','club_admin','super_admin','cashier');
CREATE TABLE public.user_roles(id uuid PRIMARY KEY,user_id uuid NOT NULL,role public.app_role NOT NULL,UNIQUE(user_id,role));
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
INSERT INTO public.user_roles VALUES(u(50),u(5),'super_admin'),(u(60),u(6),'club_admin'),(u(70),u(7),'cashier');
CREATE FUNCTION public.has_role(actor uuid, required app_role) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT EXISTS (SELECT FROM public.user_roles WHERE user_id=actor AND role=required)
$$;
ALTER TABLE public.chat_groups ADD COLUMN is_public boolean NOT NULL DEFAULT false;
CREATE OR REPLACE FUNCTION public.is_group_member(_user_id uuid, _group_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.chat_group_members
    WHERE group_id = _group_id AND user_id = _user_id
  )
$$;
CREATE POLICY "DM chat visible to participants"
ON public.direct_chats FOR SELECT
USING (auth.uid() = user_a OR auth.uid() = user_b OR has_role(auth.uid(), 'super_admin'::app_role));
CREATE POLICY "DM messages visible to participants"
ON public.direct_messages FOR SELECT
USING (
  EXISTS (
    SELECT 1 FROM public.direct_chats c
    WHERE c.id = direct_messages.chat_id
      AND (auth.uid() = c.user_a OR auth.uid() = c.user_b OR has_role(auth.uid(), 'super_admin'::app_role))
  )
);
CREATE POLICY "View public or member groups"
ON public.chat_groups FOR SELECT TO authenticated
USING (
  deleted_at IS NULL
  AND (is_public = true OR public.is_group_member(auth.uid(), id))
);
CREATE POLICY "Members view membership of their groups"
ON public.chat_group_members FOR SELECT TO authenticated
USING (public.is_group_member(auth.uid(), group_id));
CREATE POLICY "Members read messages"
ON public.chat_group_messages FOR SELECT TO authenticated
USING (public.is_group_member(auth.uid(), group_id));
CREATE POLICY hidden ON direct_messages AS RESTRICTIVE FOR SELECT TO authenticated USING(id<>u(23));
CREATE PUBLICATION supabase_realtime;
\ir ../migrations/20270129004854_chat_reports_v1.sql
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000001';
DO $$ DECLARE item record; BEGIN
 IF report_chat_message_v1(u(1),'dm',u(10),u(20),'spam')<>'received' THEN RAISE EXCEPTION 'dm'; END IF;
 IF report_chat_message_v1(u(1),'dm',u(10),u(20),'privacy')<>'already_reported' THEN RAISE EXCEPTION 'duplicate'; END IF;
 IF report_chat_message_v1(u(1),'group',u(30),u(40),'fraud')<>'received' THEN RAISE EXCEPTION 'group'; END IF;
 FOR item IN SELECT * FROM (VALUES (1,'dm',10,21),(1,'dm',11,22),(1,'dm',10,23),(1,'dm',11,20),
   (2,'dm',10,20),(1,'group',31,41),(1,'group',30,42),(1,'group',30,20),(1,'booking',10,20),
   (1,'work',10,20)) AS tests(actor,space,thread,msg) LOOP
  BEGIN
   PERFORM report_chat_message_v1(u(item.actor),item.space,u(item.thread),u(item.msg),'spam');
   RAISE EXCEPTION 'unexpected access %',item;
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END LOOP;
 BEGIN PERFORM report_chat_message_v1(u(1),'dm',u(10),u(24),'free text'); RAISE EXCEPTION 'reason'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM * FROM chat_reports_v1; RAISE EXCEPTION 'client read'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO chat_reports_v1(space,thread,message,reason) VALUES('dm',u(11),u(22),'spam'); RAISE EXCEPTION 'raw'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO chat_reports_v1(space,thread,message,reason,reported_user) VALUES('dm',u(10),u(24),'spam',u(4)); RAISE EXCEPTION 'spoof'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000005';
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM direct_messages WHERE id=u(20)) THEN RAISE EXCEPTION 'missing admin read fixture'; END IF;
 BEGIN PERFORM report_chat_message_v1(u(5),'dm',u(10),u(20),'privacy');
 RAISE EXCEPTION 'nonparticipant admin'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000003';
SELECT report_chat_message_v1(u(3),'group',u(30),u(40),'harassment');
RESET ROLE;
DELETE FROM chat_group_members WHERE user_id=u(3);
SET ROLE authenticated;
DO $$ BEGIN
 BEGIN PERFORM report_chat_message_v1(u(3),'group',u(30),u(40),'spam'); RAISE EXCEPTION 'removed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM chat_reports_v1)<>3 OR EXISTS(SELECT FROM chat_reports_v1 r
   WHERE reported_user<>u(2) OR r::text LIKE '%private%' OR (message=u(20) AND reason<>'spam'))
 OR has_function_privilege('anon','public.report_chat_message_v1(uuid,text,uuid,uuid,text)','EXECUTE')
 THEN RAISE EXCEPTION 'unexpected report data or grants'; END IF;
END $$;
\echo PASS actor, DM and group membership, source RLS, replay, privacy
