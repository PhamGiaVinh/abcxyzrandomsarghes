-- Disable the client entry first. Preserve private audit history and grants for controlled recovery.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $$ BEGIN
 IF to_regprocedure('public.booking_support_queue_v2(uuid)') IS NOT NULL
 OR to_regprocedure('public.booking_support_image_v1(uuid,uuid,uuid,uuid)') IS NOT NULL
 OR to_regclass('private.task_lead_v1') IS NOT NULL
 -- 4851 retains its audit table permanently. Check its live trigger function instead.
 OR to_regprocedure('private.retire_club_access_v1()') IS NOT NULL
 THEN RAISE EXCEPTION 'Retire dependent booking receipts, image, tasks and access controls first'; END IF;
END $$;
DROP TRIGGER booking_guest_reply_v1 ON public.chat_messages;
DROP TRIGGER retire_booking_grant_v1 ON public.staff;
DROP FUNCTION public.booking_support_clubs_v1(),
 public.set_booking_agent_v1(uuid,uuid,uuid,boolean),
 public.booking_support_queue_v1(uuid),
 public.booking_support_thread_v1(uuid,uuid,uuid),
 public.booking_support_act_v1(uuid,uuid,bigint,text,uuid,uuid,text);
DROP FUNCTION private.booking_guest_reply_v1(),private.booking_retire_v1(),private.booking_access_v1(uuid,uuid);
UPDATE private.booking_agent_v1 SET revoked_at=clock_timestamp() WHERE revoked_at IS NULL;
ALTER TABLE private.booking_agent_v1 RENAME TO booking_agent_v1_retired_4833;
ALTER TABLE private.booking_event_v1 RENAME TO booking_event_v1_retired_4833;
COMMIT;
