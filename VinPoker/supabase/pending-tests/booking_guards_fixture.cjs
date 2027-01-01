// Generate SQL for an empty local test_booking_support_image_v1 database.
const fs=require('node:fs');
const base=fs.readFileSync('supabase/pending-tests/booking_support_image_v1.sql','utf8')
 .replaceAll('\r\n','\n').split("DO $$ BEGIN\n IF has_function_privilege('anon'");
if(base.length!==2)throw Error('fixture drift');
const sql=[base[0].replaceAll('\\ir ../migrations/','\\i supabase/migrations/'),String.raw`
CREATE TYPE public.staff_department AS ENUM ('floor','cashier','tracker','service','security');
ALTER TABLE public.staff ADD department public.staff_department DEFAULT 'service';
CREATE TABLE public.dealers (LIKE public.staff);
\i supabase/migrations/20270129004834_club_tasks_v1.sql
\i supabase/migrations/20270129004860_booking_guards_v1.sql
SET test.actor='00000000-0000-4000-8000-000000000011';
SELECT public.set_booking_agent_v1(u(1),u(31),u(41),true);
DO $$ DECLARE mode text; BEGIN
 FOREACH mode IN ARRAY ARRAY['archive','deleted'] LOOP
  UPDATE public.booking_chats SET archived_at=CASE WHEN mode='archive' THEN now() END WHERE id=u(51);
  UPDATE public.tournaments SET deleted_at=CASE WHEN mode='deleted' THEN now() END WHERE id=u(21);
  PERFORM set_config('test.actor',u(41)::text,true);
  IF public.booking_support_queue_v2(u(1))->'items' IS DISTINCT FROM '[]'::jsonb
   OR public.booking_unread_counts_v1(u(1)) IS DISTINCT FROM '{}'::jsonb THEN RAISE EXCEPTION 'queue %',mode; END IF;
  BEGIN PERFORM public.booking_support_thread_v1(u(1),u(51)); RAISE EXCEPTION 'thread'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.booking_support_image_v1(u(41),u(1),u(51),u(101)); RAISE EXCEPTION 'image'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.booking_mark_seen_v1(u(41),u(1),u(51),ARRAY[u(101)]); RAISE EXCEPTION 'seen'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.booking_support_act_v1(u(1),u(51),0,'claim',u(201)); RAISE EXCEPTION 'claim'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('test.actor',u(11)::text,true);
  BEGIN PERFORM public.club_task_create_v1(u(1),u(32),'Check',u(202),u(51)); RAISE EXCEPTION 'task'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END LOOP;
 IF EXISTS(TABLE private.booking_event_v1) OR EXISTS(TABLE private.booking_seen_v1) OR EXISTS(TABLE private.club_task_v1) THEN RAISE EXCEPTION 'unexpected write'; END IF;
 UPDATE public.tournaments SET deleted_at=NULL WHERE id=u(21);
 PERFORM public.club_task_create_v1(u(1),u(32),'Check',u(202),u(51));
END $$;
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000041';
DO $$ BEGIN
 IF (public.booking_support_queue_v2(u(1))#>>'{items,0,unread}')::int IS DISTINCT FROM 5 THEN RAISE EXCEPTION 'restore'; END IF;
 PERFORM public.booking_support_thread_v1(u(1),u(51));
 PERFORM public.booking_support_image_v1(u(41),u(1),u(51),u(101));
 PERFORM public.booking_mark_seen_v1(u(41),u(1),u(51),ARRAY[u(101)]);
 PERFORM public.booking_support_act_v1(u(1),u(51),0,'claim',u(201));
END $$;
RESET ROLE;
UPDATE public.booking_chats SET archived_at=now() WHERE id=u(51);
SET test.actor='00000000-0000-4000-8000-000000000061';
DO $$ BEGIN
 IF private.booking_media_allowed_v1(fixture_path(61,51,77),true) OR NOT private.booking_media_allowed_v1(fixture_path(61,51,71),false)
 THEN RAISE EXCEPTION 'upload or lost history'; END IF;
END $$;
INSERT INTO public.chat_messages(chat_id,sender_id,kind,content) VALUES(u(51),u(61),'text','late');
UPDATE public.booking_chats SET archived_at=NULL WHERE id=u(51);
UPDATE public.tournaments SET deleted_at=now() WHERE id=u(21);
INSERT INTO public.chat_messages(chat_id,sender_id,kind,content) VALUES(u(51),u(61),'text','late');
UPDATE public.tournaments SET deleted_at=NULL WHERE id=u(21);

\i supabase/pending-migrations/ROLLBACK_20270129004860_booking_guards_v1.sql
DO $$ BEGIN
 IF (SELECT count(*) FROM public.chat_messages)<>8 OR (SELECT count(*) FROM private.booking_event_v1)<>1
 OR (SELECT count(*) FROM private.club_task_v1)<>1 OR (SELECT count(*) FROM private.booking_seen_v1)<>1 THEN RAISE EXCEPTION 'history'; END IF;
END $$;`].join('\n');
if(process.argv.includes('--race')){
 const split=sql.split('\\i supabase/pending-migrations/ROLLBACK_');
 if(split.length!==2)throw Error('rollback marker');
 console.log(split[0],"SET test.actor='00000000-0000-4000-8000-000000000011';SELECT public.set_booking_agent_v1(u(1),u(32),u(42),true);");
}else console.log(sql);
