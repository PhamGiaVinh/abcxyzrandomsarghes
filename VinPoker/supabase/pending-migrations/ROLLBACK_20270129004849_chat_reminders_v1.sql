-- Turn off chatReminders first. Preserve personal marks when populated.
BEGIN;
SET LOCAL lock_timeout='3s';
LOCK TABLE public.chat_reminder_marks_v1 IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT FROM public.chat_reminder_marks_v1) THEN RAISE EXCEPTION 'marks_exist_keep_schema'; END IF;
END $$;
DROP FUNCTION public.chat_reminders_v1(uuid,text,uuid,boolean);
DROP TABLE public.chat_reminder_marks_v1;
DROP FUNCTION public.chat_reminder_scope_v1(text,uuid);
COMMIT;
