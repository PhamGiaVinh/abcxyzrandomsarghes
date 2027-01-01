\set ON_ERROR_STOP on
-- Empty local database only, existing anon/authenticated roles.
DO $$ BEGIN
 IF current_database() NOT IN ('test_club_work_chat_v1') OR to_regclass('public.clubs') IS NOT NULL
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
\ir ../migrations/20270129004833_booking_support_v1.sql
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000011';
SELECT public.set_booking_agent_v1(u(1),u(31),u(41),true);
SELECT public.set_booking_agent_v1(u(1),u(32),u(42),true);
RESET ROLE;
CREATE TYPE public.staff_department AS ENUM ('floor','cashier','tracker','service','security');
ALTER TABLE public.staff ADD department public.staff_department DEFAULT 'service';
CREATE TABLE public.dealers (LIKE public.staff);
INSERT INTO public.dealers(id,user_id,club_id,full_name,status) VALUES(u(34),u(44),u(1),'D','active');
INSERT INTO public.chat_messages(chat_id,sender_id,kind,content) VALUES(u(51),u(61),'text','PRIVATE-GUEST');
\ir ../migrations/20270129004834_club_tasks_v1.sql
INSERT INTO public.staff VALUES(u(35),u(42),u(2),'B','active',null,'service');
CREATE PUBLICATION supabase_realtime;
\ir ../migrations/20270129004835_club_work_chat_v1.sql
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000041';
SELECT public.work_send_v1(u(1),'dm:'||u(42),'Only A',u(101));
SELECT public.work_send_v1(u(1),'dm:'||u(42),'Only A',u(101));
SELECT public.work_send_v1(u(2),'dm:'||u(42),'Only B',u(102));
SELECT public.work_send_v1(u(1),'dept:service','Shift',u(103));
DO $$ BEGIN
 BEGIN PERFORM public.work_send_v1(u(1),'notice','Bad',u(104)); RAISE EXCEPTION 'notice'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.work_send_v1(u(1),'dept:dealer','Bad',u(105)); RAISE EXCEPTION 'other dept'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.work_send_v1(u(2),'dm:'||u(44),'Bad',u(106)); RAISE EXCEPTION 'wrong club'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.work_send_v1(u(1),'dm:'||u(42),'Changed',u(101)); RAISE EXCEPTION 'retry'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000011';
SELECT public.work_send_v1(u(1),'notice','Official',u(107)) AS source \gset
SELECT public.work_task_v1(u(1),'notice',:source,u(34),'Check desk',u(108),null,'normal');
DO $$ BEGIN
 BEGIN PERFORM public.work_task_v1(u(1),'notice',1,u(34),'Bad',u(109),null,'normal'); RAISE EXCEPTION 'cross room task'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000042';
DO $$ DECLARE page jsonb; seq bigint; BEGIN
 page:=public.work_page_v1(u(1),'dm:'||u(41));
 IF jsonb_array_length(page)<>1 OR page->0->>'body' IS DISTINCT FROM 'Only A' THEN RAISE EXCEPTION 'mix'; END IF;
 seq:=(page->0->>'seq')::bigint;
 IF (SELECT count(*) FROM public.work_chat_signal_v1)<>2 THEN RAISE EXCEPTION 'signal RLS'; END IF;
 IF NOT EXISTS(SELECT FROM jsonb_array_elements(public.work_inbox_v1(u(1))) r WHERE r->>'key'='dm:'||u(41) AND r->>'unread'='1') THEN RAISE EXCEPTION 'missing unread'; END IF;
 PERFORM public.work_seen_v1(u(1),'dm:'||u(41),seq);
 IF EXISTS(SELECT FROM jsonb_array_elements(public.work_inbox_v1(u(1))) r WHERE r->>'key'='dm:'||u(41) AND r->>'unread'<>'0') THEN RAISE EXCEPTION 'stale'; END IF;
 BEGIN PERFORM public.work_seen_v1(u(2),'dm:'||u(41),seq); RAISE EXCEPTION 'wrong cursor'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
UPDATE public.staff SET status='inactive' WHERE id=u(32);
SET ROLE authenticated;
DO $$ BEGIN
 BEGIN PERFORM public.work_page_v1(u(1),'dm:'||u(41)); RAISE EXCEPTION 'offboard'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF public.work_page_v1(u(2),'dm:'||u(41))->0->>'body' IS DISTINCT FROM 'Only B' THEN RAISE EXCEPTION 'lost B'; END IF;
END $$;
RESET ROLE;
\ir ../pending-migrations/ROLLBACK_20270129004835_club_work_chat_v1.sql
DO $$ BEGIN IF (SELECT count(*) FROM public.chat_messages)<>1 THEN RAISE EXCEPTION 'booking writes'; END IF; END $$;
