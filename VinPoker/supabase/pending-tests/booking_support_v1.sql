\set ON_ERROR_STOP on
-- Empty local database only, existing anon/authenticated roles.
DO $$ BEGIN
 IF current_database()<>'test_booking_support_v1' OR to_regclass('public.booking_chats') IS NOT NULL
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
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000011';
SELECT public.set_booking_agent_v1(u(1),u(31),u(41),true);
SELECT public.set_booking_agent_v1(u(1),u(32),u(42),true);
SET test.actor='00000000-0000-4000-8000-000000000041';
DO $$ BEGIN
 IF jsonb_array_length(public.booking_support_clubs_v1())<>1 THEN RAISE EXCEPTION 'club leak'; END IF;
 IF public.booking_support_queue_v1(u(1))->'items'->0->>'state' IS DISTINCT FROM 'new' THEN RAISE EXCEPTION 'initial'; END IF;
 BEGIN PERFORM public.booking_support_queue_v1(u(2)); RAISE EXCEPTION 'other club'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.set_booking_agent_v1(u(1),u(32),u(42),false); RAISE EXCEPTION 'self authorized'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
-- Opening the inbox or thread never accepts a request.
SELECT public.booking_support_thread_v1(u(1),u(51));
RESET ROLE;
DO $$ BEGIN
 IF EXISTS(SELECT FROM private.booking_event_v1) OR EXISTS(SELECT FROM public.booking_chats WHERE club_last_read_at IS NOT NULL)
 THEN RAISE EXCEPTION 'a read changed state'; END IF;
END $$;
SET ROLE authenticated;
SELECT public.booking_support_act_v1(u(1),u(51),0,'claim',u(81));
SELECT public.booking_support_act_v1(u(1),u(51),0,'claim',u(81));
SET test.actor='00000000-0000-4000-8000-000000000042';
DO $$ BEGIN
 BEGIN PERFORM public.booking_support_act_v1(u(1),u(51),0,'claim',u(82)); RAISE EXCEPTION 'double claim'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM public.booking_support_act_v1(u(1),u(51),1,'resolve',u(83)); RAISE EXCEPTION 'not assigned'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000041';
SELECT public.booking_support_act_v1(u(1),u(51),1,'transfer',u(84),u(42));
SET test.actor='00000000-0000-4000-8000-000000000042';
SELECT public.booking_support_act_v1(u(1),u(51),2,'reply',u(85),null,'Hello');
SELECT public.booking_support_act_v1(u(1),u(51),2,'reply',u(85),null,'Hello');
DO $$ BEGIN
 IF public.booking_support_thread_v1(u(1),u(51))->0->>'request' IS DISTINCT FROM u(85)::text THEN RAISE EXCEPTION 'ack missing'; END IF;
END $$;
DO $$ BEGIN
 BEGIN PERFORM public.booking_support_act_v1(u(1),u(51),2,'reply',u(85),null,'different'); RAISE EXCEPTION 'reused reply key';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;
SELECT public.booking_support_act_v1(u(1),u(51),3,'wait',u(86));
RESET ROLE;
INSERT INTO public.chat_messages(chat_id,sender_id,kind,content) VALUES(u(51),u(61),'text','Response');
DO $$ BEGIN
 IF (SELECT count(*) FROM public.chat_messages)<>2 OR EXISTS(SELECT FROM public.booking_chats WHERE club_last_read_at IS NOT NULL) THEN RAISE EXCEPTION 'retry or read side effect'; END IF;
END $$;
SET ROLE authenticated;
SELECT public.booking_support_act_v1(u(1),u(51),5,'resolve',u(87));
SELECT public.booking_support_act_v1(u(1),u(51),6,'close',u(88));
RESET ROLE;
UPDATE public.staff SET status='inactive' WHERE id=u(32);
INSERT INTO public.chat_messages(chat_id,sender_id,kind,content) VALUES(u(51),u(61),'text','Return');
SET ROLE authenticated;
DO $$ BEGIN
 BEGIN PERFORM public.booking_support_thread_v1(u(1),u(51)); RAISE EXCEPTION 'revocation'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000009';
DO $$ BEGIN
 IF public.booking_support_queue_v1(u(1))->'items'->0->>'state' IS DISTINCT FROM 'new' THEN RAISE EXCEPTION 'reopen'; END IF;
 IF jsonb_array_length(public.booking_support_thread_v1(u(1),u(51)))<>3 THEN RAISE EXCEPTION 'thread'; END IF;
END $$;
RESET ROLE;
\if :{?support_race}
UPDATE public.staff SET status='active' WHERE id=u(32);
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000011';
SELECT public.set_booking_agent_v1(u(1),u(32),u(42),true);
RESET ROLE;
\! node supabase/pending-tests/booking_support_race_v1.mjs
\if :SHELL_ERROR
 DO $$ BEGIN RAISE EXCEPTION 'support race failed'; END $$;
\endif
\endif
\ir ../pending-migrations/ROLLBACK_20270129004833_booking_support_v1.sql
DO $$ BEGIN IF (SELECT count(*) FROM public.chat_messages WHERE chat_id=u(51))<>3 THEN RAISE EXCEPTION 'history lost'; END IF; END $$;

\echo PASS claim, handoff, reply, reopen and rollback
