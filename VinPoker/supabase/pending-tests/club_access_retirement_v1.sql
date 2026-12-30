\set ON_ERROR_STOP on
-- Empty local PG17 database test_club_access_retirement only. Run with psql -X
-- then bash club_access_retirement_race_v1.sh from this same directory.
DO $$ BEGIN
 IF current_database()<>'test_club_access_retirement' OR to_regclass('public.clubs') IS NOT NULL
 THEN RAISE EXCEPTION 'empty local fixture required'; END IF;
END $$;
\ir task_recipient_v2.sql
-- The preceding fixture tests rollback of 4848. Restore its current RPCs.
\ir ../pending-migrations/20270129004848_task_recipient_v2.sql
\ir ../pending-migrations/20270129004851_club_access_retirement_v1.sql
-- Discard this test transaction so the original role and history checks remain independent.
BEGIN;
SET LOCAL test.actor='00000000-0000-4000-8000-000000000012';
SET LOCAL ROLE authenticated;
SELECT public.club_task_lead_v1(u(2),u(33),u(41),'service',true);
SELECT public.set_booking_agent_v1(u(2),u(33),u(41),true);
SET LOCAL test.actor='00000000-0000-4000-8000-000000000041';
SELECT public.booking_support_act_v1(u(1),u(51),0,'claim',u(701),NULL,NULL);
RESET ROLE;
UPDATE public.clubs SET owner_id=owner_id,name='Updated' WHERE id=u(1);
DO $$ BEGIN
 IF NOT private.booking_access_v1(u(1),u(41)) OR NOT private.task_manager_v1(u(1),'service',u(41))
 THEN RAISE EXCEPTION 'unchanged owner'; END IF;
END $$;
UPDATE public.clubs SET owner_id=u(13) WHERE id=u(1);
UPDATE public.clubs SET owner_id=u(11) WHERE id=u(1);
DO $$ DECLARE b boolean:=private.booking_access_v1(u(1),u(41));
 lead boolean:=private.task_manager_v1(u(1),'service',u(41));
BEGIN
 IF b OR lead THEN RAISE EXCEPTION 'grant revival support=% lead=%',b,lead; END IF;
 IF NOT private.booking_access_v1(u(1),u(9)) OR NOT private.booking_access_v1(u(1),u(11))
 OR NOT private.booking_access_v1(u(2),u(41)) OR NOT private.task_manager_v1(u(2),'service',u(41))
 THEN RAISE EXCEPTION 'admin owner or unrelated tenant'; END IF;
END $$;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 BEGIN PERFORM public.booking_support_thread_v1(u(1),u(51)); RAISE EXCEPTION 'former agent';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.club_task_create_v2(u(1),u(31),u(41),'service','Not authorized',u(710),NULL,'normal',NULL,false,NULL,NULL);
 RAISE EXCEPTION 'former lead assigned'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.booking_support_act_v1(u(1),u(51),1,'reply',u(711),NULL,'Not authorized');
 RAISE EXCEPTION 'former agent replied'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF public.club_task_board_v1(u(1))->'people' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'former lead'; END IF;
END $$;
SET LOCAL test.actor='00000000-0000-4000-8000-000000000011';
DO $$ DECLARE item jsonb; BEGIN
 SELECT x INTO STRICT item FROM jsonb_array_elements(public.booking_support_queue_v1(u(1))->'items') x
 WHERE x->>'id'=u(51)::text;
 IF item->>'state' IS DISTINCT FROM 'new' OR item->>'assignee' IS NOT NULL THEN RAISE EXCEPTION 'stranded request'; END IF;
END $$;
SELECT public.booking_support_act_v1(u(1),u(51),1,'claim',u(702),NULL,NULL);
SELECT public.club_task_lead_v1(u(1),u(31),u(41),'service',true);
RESET ROLE;
DO $$ BEGIN
 IF NOT private.task_manager_v1(u(1),'service',u(41)) OR private.booking_access_v1(u(1),u(41))
 THEN RAISE EXCEPTION 'grant is not independent'; END IF;
 IF (SELECT count(*) FROM private.booking_event_v1 WHERE chat_id=u(51))<>2
 OR (SELECT count(*) FROM private.task_history_v1)<>5 OR (SELECT count(*) FROM public.chat_messages)<>1
 THEN RAISE EXCEPTION 'history changed'; END IF;
END $$;
ROLLBACK;
\echo PASS scoped owner change, explicit regrant and support re-claim
