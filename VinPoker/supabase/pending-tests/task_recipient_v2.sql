\set ON_ERROR_STOP on
-- Empty local database only, existing anon/authenticated roles.
DO $$ BEGIN
 IF current_database() NOT IN ('test_task_recipient_v2','test_club_access_retirement','test_task_history_v1','test_work_sync','test_work_stack') OR to_regclass('public.clubs') IS NOT NULL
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
\ir ../migrations/20270129004848_task_recipient_v2.sql
\if :{?recipient_race}
\quit
\endif
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000011';
SELECT public.club_task_lead_v1(u(1),u(31),u(41),'service',true);
SELECT public.work_send_v1(u(1),'notice','Internal source',u(301)) AS source \gset
SELECT public.club_task_create_v2(u(1),u(34),u(44),'dealer','Desk',u(302),NULL,'normal',NULL,false,'notice',:source);
SELECT public.club_task_create_v2(u(1),u(31),u(41),'service','Manual',u(303),NULL,'normal',NULL,false,NULL,NULL);
SET test.actor='00000000-0000-4000-8000-000000000041';
DO $$ DECLARE t uuid; BEGIN
 BEGIN PERFORM public.club_task_create_v1(u(1),u(32),'Old',u(320),u(51)); RAISE EXCEPTION 'old path'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.club_task_create_v2(u(1),u(32),u(42),'service','No review',u(321),NULL,'normal',u(51),false,NULL,NULL); RAISE EXCEPTION 'review'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.club_task_create_v2(u(1),u(32),u(42),'service','Other club',u(322),NULL,'normal',u(52),true,NULL,NULL); RAISE EXCEPTION 'tenant'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.club_task_create_v2(u(1),u(34),u(44),'dealer','Dealer',u(323),NULL,'normal',NULL,false,NULL,NULL); RAISE EXCEPTION 'wrong department'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 t:=public.club_task_create_v2(u(1),u(32),u(42),'service','Check seats',u(304),NULL,'high',u(51),true,NULL,NULL);
 IF t IS DISTINCT FROM public.club_task_create_v2(u(1),u(32),u(42),'service','Check seats',u(304),NULL,'high',u(51),true,NULL,NULL) THEN RAISE EXCEPTION 'retry'; END IF;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000042';
DO $$ DECLARE b text; BEGIN
 b:=public.club_task_board_v1(u(1))::text;
 IF b NOT LIKE '%Check seats%' OR b LIKE '%PRIVATE-GUEST%' OR b LIKE '%'||u(51)::text||'%' THEN RAISE EXCEPTION 'private booking'; END IF;
 BEGIN PERFORM public.club_task_create_v2(u(1),u(32),u(42),'service','Agent only',u(324),NULL,'normal',u(51),true,NULL,NULL); RAISE EXCEPTION 'not a lead'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT task AS manual FROM private.task_history_v1 WHERE request=u(303) \gset
UPDATE public.staff SET user_id=u(43) WHERE id=u(32);
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000011';
-- A relinked staff record must not silently inherit a previous account's task.
BEGIN;
SET LOCAL test.actor='00000000-0000-4000-8000-000000000043';
DO $$ BEGIN
 IF public.club_task_board_v1(u(1))::text LIKE '%Check seats%' THEN RAISE EXCEPTION 'automatic handoff'; END IF;
END $$;
SET LOCAL test.actor='00000000-0000-4000-8000-000000000011';
DO $$ DECLARE item jsonb; task_id uuid; BEGIN
 SELECT entry INTO STRICT item FROM jsonb_array_elements(public.club_task_board_v1(u(1))->'tasks') entry
 WHERE entry->>'description'='Check seats';
 IF item->'name' IS DISTINCT FROM 'null'::jsonb OR item->>'member'<>u(32)::text
 OR item->>'manager'<>'true' OR item->>'mine'<>'false' THEN RAISE EXCEPTION 'handoff visibility'; END IF;
 task_id:=(item->>'id')::uuid;
 FOR i IN 1..2 LOOP
  IF public.club_task_act_v2(u(1),task_id,1,'transfer',u(330),u(32),u(43),'service',NULL) IS DISTINCT FROM 2
  THEN RAISE EXCEPTION 'handoff retry'; END IF;
 END LOOP;
END $$;
SET LOCAL test.actor='00000000-0000-4000-8000-000000000043';
DO $$ DECLARE item jsonb; BEGIN
 SELECT entry INTO STRICT item FROM jsonb_array_elements(public.club_task_board_v1(u(1))->'tasks') entry
 WHERE entry->>'description'='Check seats';
 IF item->>'mine'<>'true' OR item->>'state'<>'assigned' OR item->>'name'<>'B'
 OR jsonb_array_length(item->'history')<>2 OR item#>>'{history,1,action}'<>'transfer'
 OR item::text LIKE '%PRIVATE-GUEST%' OR item::text LIKE '%'||u(51)::text||'%'
 THEN RAISE EXCEPTION 'handoff history'; END IF;
END $$;
SET LOCAL test.actor='00000000-0000-4000-8000-000000000042';
DO $$ BEGIN
 IF public.club_task_board_v1(u(2))::text LIKE '%Check seats%' THEN RAISE EXCEPTION 'cross club'; END IF;
 BEGIN PERFORM public.club_task_board_v1(u(1)); RAISE EXCEPTION 'former recipient'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;
\echo PASS explicit handoff after relink
SELECT set_config('test.manual',:'manual',false);
DO $$ DECLARE t uuid:=current_setting('test.manual')::uuid; BEGIN
 BEGIN PERFORM public.club_task_create_v2(u(1),u(32),u(42),'service','Stale',u(325),NULL,'normal',u(51),true,NULL,NULL); RAISE EXCEPTION 'stale review'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM public.club_task_act_v2(u(1),t,1,'transfer',u(326),u(32),u(42),'service',NULL); RAISE EXCEPTION 'stale transfer'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 IF public.club_task_act_v2(u(1),t,1,'transfer',u(305),u(32),u(43),'service',NULL)<>2 THEN RAISE EXCEPTION 'transfer'; END IF;
 IF public.club_task_act_v2(u(1),t,1,'transfer',u(305),u(32),u(43),'service',NULL)<>2 THEN RAISE EXCEPTION 'transfer retry'; END IF;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000043';
SELECT public.club_task_act_v2(u(1),:'manual',2,'accept',u(306),NULL,NULL,NULL,NULL);
RESET ROLE;
UPDATE public.staff SET department='floor' WHERE id=u(32);
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000011';
DO $$ BEGIN
 BEGIN PERFORM public.club_task_create_v2(u(1),u(32),u(43),'service','Moved',u(327),NULL,'normal',NULL,false,NULL,NULL); RAISE EXCEPTION 'moved dept'; EXCEPTION WHEN serialization_failure THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF EXISTS(SELECT FROM private.task_history_v1 WHERE request BETWEEN u(320) AND u(327))
 OR (SELECT count(*) FROM private.club_task_v1)<>3 OR (SELECT count(*) FROM private.task_history_v1)<>5
 OR (SELECT count(*) FROM private.work_task_source_v1)<>1 THEN RAISE EXCEPTION 'audit'; END IF;
 IF has_function_privilege('authenticated','public.work_task_v1(uuid,text,bigint,uuid,text,uuid,timestamptz,text)','EXECUTE')
 OR has_function_privilege('authenticated','public.club_task_act_v1(uuid,uuid,int,text,uuid,uuid,text)','EXECUTE')
 OR has_function_privilege('anon','public.club_task_create_v2(uuid,uuid,uuid,text,text,uuid,timestamptz,text,uuid,boolean,text,bigint)','EXECUTE') THEN RAISE EXCEPTION 'grants'; END IF;
END $$;
\ir ../pending-migrations/ROLLBACK_20270129004848_task_recipient_v2.sql
DO $$ BEGIN
 IF (SELECT count(*) FROM private.task_history_v1)<>5 OR (SELECT count(*) FROM public.chat_messages)<>1
 OR NOT has_function_privilege('authenticated','public.club_task_create_v1(uuid,uuid,text,uuid,uuid,timestamptz,text)','EXECUTE')
 OR to_regprocedure('private.task_recipient_v2(uuid,uuid,uuid,text)') IS NOT NULL THEN RAISE EXCEPTION 'rollback'; END IF;
END $$;
\echo PASS recipient, review, booking scope, origin, privilege, duplicate, transfer and rollback
