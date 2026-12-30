\set ON_ERROR_STOP on
-- Fresh isolated PostgreSQL database, existing anon and authenticated roles.
DO $$ BEGIN
 IF current_database() <> 'test_chat_replies_v1' OR to_regclass('public.direct_messages') IS NOT NULL
 THEN RAISE EXCEPTION 'empty local fixture required'; END IF;
END $$;
CREATE SCHEMA private;
CREATE SCHEMA auth;
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations(version text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('test.actor')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE TABLE public.direct_messages(id uuid PRIMARY KEY, chat_id uuid NOT NULL, sender_id uuid NOT NULL, content text NOT NULL);
CREATE TABLE public.chat_messages(LIKE public.direct_messages INCLUDING ALL);
CREATE TABLE public.chat_group_messages(id uuid PRIMARY KEY, group_id uuid NOT NULL, sender_id uuid NOT NULL, content text NOT NULL, deleted_at timestamptz);
DO $$
DECLARE tab text;
BEGIN
  FOREACH tab IN ARRAY ARRAY['direct_messages','chat_messages','chat_group_messages'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tab);
    EXECUTE format('CREATE POLICY reader ON public.%I FOR SELECT TO authenticated USING (content <> ''hidden'')',tab);
    EXECUTE format('CREATE POLICY writer ON public.%I FOR INSERT TO authenticated WITH CHECK (sender_id=auth.uid())',tab);
    EXECUTE format('CREATE POLICY editor ON public.%I FOR UPDATE TO authenticated USING (sender_id=auth.uid())',tab);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.%I TO authenticated',tab);
  END LOOP;
END $$;
\ir ../migrations/20270129004843_chat_replies_v1.sql
\ir ../pending-migrations/ROLLBACK_20270129004843_chat_replies_v1.sql
\ir ../migrations/20270129004843_chat_replies_v1.sql
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000001';
DO $$
DECLARE tab text; scope_col text; a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
  parent uuid; child uuid; hidden uuid; action text;
BEGIN
  FOREACH tab IN ARRAY ARRAY['direct_messages','chat_messages','chat_group_messages'] LOOP
    scope_col:=CASE WHEN tab='chat_group_messages' THEN 'group_id' ELSE 'chat_id' END;
    parent:=gen_random_uuid(); child:=gen_random_uuid(); hidden:=gen_random_uuid();
    EXECUTE format('INSERT INTO public.%I(id,%I,sender_id,content) VALUES ($1,$2,auth.uid(),''original''),($3,$2,auth.uid(),''hidden'')',tab,scope_col) USING parent,a,hidden;
    action:=format('INSERT INTO public.%I(id,%I,sender_id,content,reply_to_id) VALUES ($1,$2,auth.uid(),''answer'',$3)',tab,scope_col);
    EXECUTE action USING child,a,parent;
    BEGIN EXECUTE action USING child,a,parent; RAISE EXCEPTION 'duplicate';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    BEGIN EXECUTE action USING gen_random_uuid(),b,parent; RAISE EXCEPTION 'other scope';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN EXECUTE action USING gen_random_uuid(),a,hidden; RAISE EXCEPTION 'invisible';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN EXECUTE action USING gen_random_uuid(),a,gen_random_uuid(); RAISE EXCEPTION 'unknown';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN EXECUTE format('UPDATE public.%I SET reply_to_id=NULL WHERE id=$1',tab) USING child; RAISE EXCEPTION 'changed link';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN EXECUTE format('UPDATE public.%I SET %I=$1 WHERE id=$2',tab,scope_col) USING b,parent; RAISE EXCEPTION 'moved parent';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END LOOP;
  UPDATE public.chat_group_messages SET deleted_at=now() WHERE id=parent;
  BEGIN EXECUTE action USING gen_random_uuid(),a,parent; RAISE EXCEPTION 'deleted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
