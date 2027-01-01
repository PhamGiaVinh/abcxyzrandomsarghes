\set ON_ERROR_STOP on
-- Isolated cluster only, wal_level=logical. Existing anon, authenticated, service_role.
DO $$ BEGIN
 IF current_database()<>'test_work_stack' OR to_regclass('public.clubs') IS NOT NULL
 THEN RAISE EXCEPTION 'empty local fixture required'; END IF;
END $$;
\ir task_recipient_v2.sql
\ir ../migrations/20270129004848_task_recipient_v2.sql
\ir ../migrations/20270129004851_club_access_retirement_v1.sql
\ir ../migrations/20270129004852_task_history_v1.sql
\ir ../migrations/20270129004853_work_read_sync_v1.sql

-- Neither the guest text nor a private attachment becomes a work message or payload.
INSERT INTO public.chat_messages(chat_id,sender_id,kind,content)
VALUES (u(51),u(61),'image','private-chat:v1:fixture-receipt');
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000011';
SELECT public.club_task_create_v2(u(1),u(34),u(44),'dealer','Review registration',u(701),NULL,'high',u(51),true,NULL,NULL);
SET test.actor='00000000-0000-4000-8000-000000000044';
DO $$ DECLARE board text:=public.club_task_board_v1(u(1))::text; BEGIN
 IF board NOT LIKE '%Review registration%' OR board LIKE '%'||u(51)::text||'%'
 OR board ~ 'PRIVATE-GUEST|fixture-receipt' THEN RAISE EXCEPTION 'dealer task privacy'; END IF;
 BEGIN PERFORM public.booking_support_thread_v1(u(1),u(51)); RAISE EXCEPTION 'dealer received booking access';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.work_inbox_v1(u(2)); RAISE EXCEPTION 'dealer crossed club';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF EXISTS(SELECT FROM private.work_message_v1 m WHERE m::text ~ 'PRIVATE-GUEST|fixture-receipt')
 OR EXISTS(SELECT FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='private')
 OR NOT EXISTS(SELECT FROM pg_publication_tables WHERE pubname='supabase_realtime' AND tablename='work_chat_signal_v1')
 THEN RAISE EXCEPTION 'unexpected work payload or publication'; END IF;
END $$;
-- Ownership reversal must not silently revive any prior delegation.
UPDATE public.clubs SET owner_id=u(99) WHERE id=u(1);
UPDATE public.clubs SET owner_id=u(11) WHERE id=u(1);
DO $$ BEGIN
 IF private.task_manager_v1(u(1),'service',u(41)) OR private.booking_access_v1(u(1),u(41))
 OR NOT EXISTS (SELECT FROM private.club_access_retired_v1 WHERE actor=u(41))
 THEN RAISE EXCEPTION 'grant revival'; END IF;
END $$;
\echo PASS combined dealer privacy and owner rotation
\ir ../pending-migrations/ROLLBACK_20270129004853_work_read_sync_v1.sql
\ir ../pending-migrations/ROLLBACK_20270129004852_task_history_v1.sql
\ir ../pending-migrations/ROLLBACK_20270129004851_club_access_retirement_v1.sql
\ir ../pending-migrations/ROLLBACK_20270129004848_task_recipient_v2.sql
\ir ../pending-migrations/ROLLBACK_20270129004835_club_work_chat_v1.sql
\ir ../pending-migrations/ROLLBACK_20270129004834_club_tasks_v1.sql
\ir ../pending-migrations/ROLLBACK_20270129004833_booking_support_v1.sql
DO $$ BEGIN
 IF (SELECT count(*) FROM private.task_history_retired_4834)<>6
 OR (SELECT count(*) FROM public.chat_messages)<>2
 OR (SELECT count(*) FROM private.club_task_retired_4834)<>4
 OR NOT EXISTS (SELECT FROM private.club_access_retired_v1 WHERE actor=u(41))
 OR EXISTS(SELECT FROM pg_publication_tables WHERE pubname='supabase_realtime')
 OR has_table_privilege('authenticated','private.club_access_retired_v1','SELECT')
 THEN RAISE EXCEPTION 'unexpected history or publication'; END IF;
END $$;
\echo PASS reverse seven preserving work, receipt and grant history
