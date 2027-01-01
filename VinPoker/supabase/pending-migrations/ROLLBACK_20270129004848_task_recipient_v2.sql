-- Disable clubTasks and revert v2 callers first. Preserve tasks, source links and audit.
BEGIN;
SET LOCAL lock_timeout='3s';
DROP FUNCTION public.club_task_create_v2(uuid,uuid,uuid,text,text,uuid,timestamptz,text,uuid,boolean,text,bigint),
 public.club_task_act_v2(uuid,uuid,int,text,uuid,uuid,uuid,text,text);
DROP FUNCTION private.task_recipient_v2(uuid,uuid,uuid,text);
GRANT EXECUTE ON FUNCTION public.club_task_create_v1(uuid,uuid,text,uuid,uuid,timestamptz,text),
 public.work_task_v1(uuid,text,bigint,uuid,text,uuid,timestamptz,text),
 public.club_task_act_v1(uuid,uuid,int,text,uuid,uuid,text) TO authenticated;
COMMIT;
