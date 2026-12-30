\set ON_ERROR_STOP on
-- Empty local database only, existing anon/authenticated roles.
DO $$ BEGIN
 IF current_database() NOT IN ('test_club_tasks_v1') OR to_regclass('public.clubs') IS NOT NULL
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
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000041';
DO $$ BEGIN
 BEGIN PERFORM public.club_task_create_v1(u(1),u(32),'Check',u(71),u(51)); RAISE EXCEPTION 'support granted assignment'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000011';
SELECT public.club_task_lead_v1(u(1),u(31),u(41),'service',true);
SELECT public.club_task_create_v1(u(1),u(34),'Dealer task',u(72));
RESET ROLE;
UPDATE public.staff SET status=status WHERE id=u(31);
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000041';
DO $$ BEGIN
 BEGIN PERFORM public.club_task_create_v1(u(1),u(34),'Dealer task',u(73)); RAISE EXCEPTION 'other dept'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.club_task_create_v1(u(1),u(32),'Bad link',u(74),u(52)); RAISE EXCEPTION 'cross club'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT public.club_task_create_v1(u(1),u(32),'Check seats',u(75),u(51)) AS task \gset
SELECT public.club_task_create_v1(u(1),u(32),'Check seats',u(75),u(51));
SET test.actor='00000000-0000-4000-8000-000000000042';
DO $$ DECLARE r jsonb:=public.club_task_board_v1(u(1)); BEGIN
 IF jsonb_array_length(r->'tasks')<>1 OR r::text LIKE '%PRIVATE-GUEST%' OR r::text LIKE '%'||u(51)::text||'%' THEN RAISE EXCEPTION 'leak'; END IF;
END $$;
SELECT public.club_task_act_v1(u(1),:'task',1,'accept',u(81));
SELECT public.club_task_act_v1(u(1),:'task',1,'accept',u(81));
DO $$ DECLARE t uuid:=(public.club_task_board_v1(u(1))->'tasks'->0->>'id')::uuid; BEGIN
 BEGIN PERFORM public.club_task_act_v1(u(1),t,1,'accept',u(91)); RAISE EXCEPTION 'stale revision'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM public.club_task_act_v1(u(1),t,2,'verify',u(92)); RAISE EXCEPTION 'early verify'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT public.club_task_act_v1(u(1),:'task',2,'start',u(82));
SELECT public.club_task_act_v1(u(1),:'task',3,'help',u(83));
SELECT public.club_task_act_v1(u(1),:'task',4,'resume',u(84));
SELECT public.club_task_act_v1(u(1),:'task',5,'finish',u(85),null,'checked');
SET test.actor='00000000-0000-4000-8000-000000000041';
SELECT public.club_task_act_v1(u(1),:'task',6,'verify',u(86));
SELECT public.club_task_act_v1(u(1),:'task',7,'close',u(87));
RESET ROLE;
UPDATE public.staff SET status='inactive' WHERE id=u(31);
UPDATE public.staff SET status='active' WHERE id=u(31);
SET ROLE authenticated;
DO $$ BEGIN
 IF jsonb_array_length(public.club_task_board_v1(u(1))->'tasks')<>0 THEN RAISE EXCEPTION 'grant revived'; END IF;
END $$;
RESET ROLE;
\ir ../pending-migrations/ROLLBACK_20270129004834_club_tasks_v1.sql
DO $$ BEGIN IF (SELECT count(*) FROM public.chat_messages)<>1 THEN RAISE EXCEPTION 'messages changed'; END IF; END $$;
