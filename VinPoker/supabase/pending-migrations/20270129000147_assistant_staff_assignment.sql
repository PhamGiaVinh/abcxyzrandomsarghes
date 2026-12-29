-- Deploy with the assignment-aware inbox (145). Old clients fail closed.
-- Rollback together with the inbox: drop the five-argument function,
-- restore the previous name and authenticated grant. Preserve all receipts.
BEGIN;
ALTER FUNCTION public.assistant_staff_send(uuid,uuid,uuid,text) RENAME TO assistant_enqueue_staff_reply;
REVOKE ALL ON FUNCTION public.assistant_enqueue_staff_reply(uuid,uuid,uuid,text)
 FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_staff_send(p_club uuid,p_case uuid,p_request uuid,p_text text,p_assignment text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE latest text;
BEGIN
 PERFORM public.assistant_check_agent(p_club);
 PERFORM 1 FROM public.assistant_support_cases
 WHERE id=p_case AND club_id=p_club AND state='assigned' AND assigned_to=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 -- Same row lock as return/close. A later take by the same person is a new assignment.
 SELECT CASE WHEN action='take' AND actor=auth.uid() THEN id::text END INTO latest
 FROM public.assistant_case_events WHERE case_id=p_case ORDER BY id DESC LIMIT 1;
 IF latest IS NULL OR latest IS DISTINCT FROM p_assignment THEN RETURN 'stale'; END IF;
 RETURN public.assistant_enqueue_staff_reply(p_club,p_case,p_request,p_text);
END $$;
REVOKE ALL ON FUNCTION public.assistant_staff_send(uuid,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_staff_send(uuid,uuid,uuid,text,text) TO authenticated;
COMMIT;
