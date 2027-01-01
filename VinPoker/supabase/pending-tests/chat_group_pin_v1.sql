\set ON_ERROR_STOP on
DO $$ BEGIN
 IF current_database() <> 'test_chat_group_pin_v1' OR to_regclass('public.direct_messages') IS NOT NULL
 THEN RAISE EXCEPTION 'empty local fixture required'; END IF;
END $$;
CREATE SCHEMA private;
CREATE SCHEMA auth;
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations(version text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('test.actor')::uuid $$;
GRANT USAGE ON SCHEMA auth, private TO authenticated;
CREATE TABLE public.chat_groups(id uuid PRIMARY KEY, created_by uuid, deleted_at timestamptz);
CREATE TABLE public.chat_group_members(group_id uuid, user_id uuid);
CREATE TABLE public.chat_group_messages(id uuid PRIMARY KEY, group_id uuid, deleted_at timestamptz, content text);
ALTER TABLE public.chat_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_group_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY active_group ON public.chat_groups FOR SELECT TO authenticated USING (deleted_at IS NULL);
CREATE POLICY own_membership ON public.chat_group_members FOR SELECT TO authenticated USING (user_id=auth.uid());
CREATE POLICY visible ON public.chat_group_messages FOR SELECT TO authenticated USING (content <> 'hidden');
GRANT SELECT ON public.chat_groups, public.chat_group_members, public.chat_group_messages TO authenticated;
INSERT INTO public.chat_groups VALUES ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001',null);
INSERT INTO public.chat_group_members SELECT id,created_by FROM public.chat_groups;
INSERT INTO public.chat_group_members SELECT id,'00000000-0000-4000-8000-000000000002' FROM public.chat_groups;
INSERT INTO public.chat_group_messages SELECT ('20000000-0000-4000-8000-00000000000'||n)::uuid,
 CASE WHEN n=3 THEN gen_random_uuid() ELSE id END, CASE WHEN n=4 THEN now() END,
 CASE WHEN n=5 THEN 'hidden' ELSE 'ok' END FROM public.chat_groups,generate_series(1,5)n;
\ir ../migrations/20270129004844_chat_group_pin_v1.sql
\ir ../pending-migrations/ROLLBACK_20270129004844_chat_group_pin_v1.sql
\ir ../migrations/20270129004844_chat_group_pin_v1.sql
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000001';
DO $$
DECLARE g uuid:='10000000-0000-4000-8000-000000000001';
 a uuid:='20000000-0000-4000-8000-000000000001'; b uuid:='20000000-0000-4000-8000-000000000002';
 v uuid; n int;
BEGIN
 IF has_function_privilege('anon','public.set_group_pin_v1(uuid,uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'anon'; END IF;
 FOR n IN 3..5 LOOP
   BEGIN
     PERFORM public.set_group_pin_v1(g,('20000000-0000-4000-8000-00000000000'||n)::uuid,null);
     RAISE EXCEPTION 'bad pin %',n;
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END LOOP;
 IF NOT public.set_group_pin_v1(g,a,null) THEN RAISE EXCEPTION 'first'; END IF;
 IF public.set_group_pin_v1(g,b,null) THEN RAISE EXCEPTION 'lost update'; END IF;
 v:=(public.read_group_pin_v1(g)->>'revision')::uuid;
 IF v IS NULL OR NOT public.set_group_pin_v1(g,b,v) THEN RAISE EXCEPTION 'replace'; END IF;
 IF public.set_group_pin_v1(g,null,v) THEN RAISE EXCEPTION 'stale'; END IF;
 IF NOT public.set_group_pin_v1(g,null,(public.read_group_pin_v1(g)->>'revision')::uuid)
 THEN RAISE EXCEPTION 'clear'; END IF;
 IF public.read_group_pin_v1(g)->>'message' IS NOT NULL THEN RAISE EXCEPTION 'clear readback'; END IF;
 IF NOT public.set_group_pin_v1(g,a,(public.read_group_pin_v1(g)->>'revision')::uuid) THEN RAISE EXCEPTION 'repin'; END IF;
 PERFORM set_config('test.actor','00000000-0000-4000-8000-000000000002',false);
 IF (public.read_group_pin_v1(g)->>'message')::uuid IS DISTINCT FROM a THEN RAISE EXCEPTION 'member'; END IF;
 BEGIN
  PERFORM public.set_group_pin_v1(g,null,(public.read_group_pin_v1(g)->>'revision')::uuid);
  RAISE EXCEPTION 'member edit';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   UPDATE public.chat_group_pins_v1 SET message_id=b WHERE group_id=g;
   IF FOUND THEN RAISE EXCEPTION 'direct update'; END IF;
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.actor','00000000-0000-4000-8000-000000000003',false);
 IF public.read_group_pin_v1(g) IS NOT NULL THEN RAISE EXCEPTION 'outsider'; END IF;
END $$;
RESET ROLE;
UPDATE public.chat_group_messages SET deleted_at=now();
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000001';
DO $$BEGIN
 IF public.read_group_pin_v1('10000000-0000-4000-8000-000000000001')->>'message' IS NOT NULL THEN RAISE EXCEPTION 'deleted'; END IF;
END $$;
RESET ROLE;
UPDATE public.chat_groups SET deleted_at=now();
SET ROLE authenticated;
DO $$BEGIN
 IF public.read_group_pin_v1('10000000-0000-4000-8000-000000000001') IS NOT NULL THEN RAISE EXCEPTION 'archived'; END IF;
END $$;
RESET ROLE;
UPDATE public.chat_groups SET deleted_at=NULL;
DELETE FROM public.chat_group_members;
SET ROLE authenticated;
DO $$BEGIN
 IF public.read_group_pin_v1('10000000-0000-4000-8000-000000000001') IS NOT NULL THEN RAISE EXCEPTION 'former'; END IF;
END $$;
