-- Pause grant writers and retire 4834/4833 in reverse dependency order.
-- Never replay archived grants. Do not roll back over active assignments.
BEGIN;
SET LOCAL lock_timeout='3s';
LOCK TABLE public.clubs,public.staff,public.dealers IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE private.booking_agent_v1,private.task_lead_v1 IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT FROM private.booking_agent_v1 WHERE revoked_at IS NULL)
 OR EXISTS(SELECT FROM private.task_lead_v1)
 THEN RAISE EXCEPTION 'retire_outstanding_club_delegations_first'; END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.set_booking_agent_v1(uuid,uuid,uuid,boolean),
 public.club_task_lead_v1(uuid,uuid,uuid,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER check_lead_binding_v1 ON private.task_lead_v1;
DROP TRIGGER retire_staff_key_v1 ON public.staff;
DROP TRIGGER retire_dealer_key_v1 ON public.dealers;
DROP TRIGGER retire_club_access_v1 ON public.clubs;
DROP FUNCTION private.check_lead_binding_v1(),private.retire_club_access_v1();
-- Retain the private archive with the original access restrictions.
COMMIT;
