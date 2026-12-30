BEGIN;
SET LOCAL lock_timeout='3s';
DROP TRIGGER staff_task_retire_v1 ON public.staff;
DROP TRIGGER dealer_task_retire_v1 ON public.dealers;
DROP FUNCTION public.club_task_act_v1(uuid,uuid,int,text,uuid,uuid,text),
 public.club_task_create_v1(uuid,uuid,text,uuid,uuid,timestamptz,text),
 public.club_task_lead_v1(uuid,uuid,uuid,text,boolean),public.club_task_board_v1(uuid),public.club_task_clubs_v1();
DROP FUNCTION private.task_manager_v1(uuid,text,uuid),private.retire_task_lead_v1();
DROP VIEW private.task_people_v1;
ALTER TABLE private.task_lead_v1 RENAME TO task_lead_retired_4834;
ALTER TABLE private.task_history_v1 RENAME TO task_history_retired_4834;
ALTER TABLE private.club_task_v1 RENAME TO club_task_retired_4834;
COMMIT;
