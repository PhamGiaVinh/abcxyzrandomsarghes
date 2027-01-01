-- Pending 4848 after 4834 and 4835. Keep clubTasks off through the contract switch.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$
DECLARE f regprocedure;
BEGIN
 IF EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004848')
 OR EXISTS(SELECT FROM pg_proc WHERE (pronamespace='public'::regnamespace AND proname IN ('club_task_create_v2','club_task_act_v2'))
    OR (pronamespace='private'::regnamespace AND proname='task_recipient_v2')) THEN
  RAISE EXCEPTION 'task_recipient_catalog_drift';
 END IF;
 FOREACH f IN ARRAY ARRAY[
   'public.club_task_create_v1(uuid,uuid,text,uuid,uuid,timestamptz,text)'::regprocedure,
   'public.work_task_v1(uuid,text,bigint,uuid,text,uuid,timestamptz,text)'::regprocedure,
   'public.club_task_act_v1(uuid,uuid,int,text,uuid,uuid,text)'::regprocedure
 ] LOOP
  IF NOT has_function_privilege('authenticated',f,'EXECUTE') OR has_function_privilege('anon',f,'EXECUTE')
    OR NOT EXISTS(SELECT FROM pg_proc WHERE oid=f AND prosecdef AND proowner=current_user::regrole) THEN
   RAISE EXCEPTION 'task_recipient_contract_drift';
  END IF;
 END LOOP;
END $$;

-- Lock the underlying rows, not the union view. Never pick one of two matching staff IDs.
CREATE FUNCTION private.task_recipient_v2(c uuid,m uuid,u uuid,d text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF u IS NULL OR d IS NULL OR m IS NULL OR NOT private.task_manager_v1(c,d,auth.uid()) THEN
  RAISE insufficient_privilege;
 END IF;
 PERFORM FROM public.staff WHERE club_id=c AND id=m FOR SHARE;
 PERFORM FROM public.dealers WHERE club_id=c AND id=m FOR SHARE;
 IF (SELECT count(*) FROM private.task_people_v1 WHERE club_id=c AND id=m)<>1
    OR NOT EXISTS(SELECT FROM private.task_people_v1 WHERE club_id=c AND id=m AND user_id=u AND dept=d) THEN
  RAISE serialization_failure USING MESSAGE='task_recipient_changed';
 END IF;
END $$;
REVOKE ALL ON FUNCTION private.task_recipient_v2(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.club_task_create_v2(
 p_club uuid,p_member uuid,p_user uuid,p_dept text,p_description text,p_request uuid,
 p_due timestamptz,p_priority text,p_booking uuid,p_reviewed boolean,p_key text,p_seq bigint
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t uuid; a uuid:=auth.uid();
BEGIN
 IF (p_key IS NULL)<>(p_seq IS NULL) OR (p_booking IS NOT NULL AND p_key IS NOT NULL)
    OR p_reviewed IS DISTINCT FROM (p_booking IS NOT NULL) OR p_request IS NULL THEN
  RAISE invalid_parameter_value;
 END IF;
 PERFORM private.task_recipient_v2(p_club,p_member,p_user,p_dept);
 PERFORM pg_advisory_xact_lock(hashtextextended(a::text||p_request::text,0));
 -- Reusing a command cannot attach a work message to a previously manual task.
 IF EXISTS(SELECT FROM private.task_history_v1 h LEFT JOIN private.work_task_source_v1 s ON s.task=h.task
           WHERE h.actor=a AND h.request=p_request AND (h.action<>'create' OR s.seq IS DISTINCT FROM p_seq)) THEN
  RAISE invalid_parameter_value;
 END IF;
 IF p_key IS NULL THEN
  t:=public.club_task_create_v1(p_club,p_member,p_description,p_request,p_booking,p_due,p_priority);
 ELSE
  t:=public.work_task_v1(p_club,p_key,p_seq,p_member,p_description,p_request,p_due,p_priority);
 END IF;
 IF NOT EXISTS(SELECT FROM private.task_history_v1 h JOIN private.club_task_v1 k ON k.id=h.task
    WHERE h.task=t AND k.club_id=p_club AND k.dept=p_dept AND h.revision=1
      AND h.member=p_member AND h.recipient=p_user AND h.actor=a AND h.request=p_request) THEN
  RAISE serialization_failure USING MESSAGE='task_recipient_changed';
 END IF;
 RETURN t;
END $$;

CREATE FUNCTION public.club_task_act_v2(
 p_club uuid,p_task uuid,p_revision int,p_action text,p_request uuid,
 p_member uuid,p_user uuid,p_dept text,p_evidence text
) RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n int;
BEGIN
 IF p_action='transfer' THEN
  PERFORM private.task_recipient_v2(p_club,p_member,p_user,p_dept);
 ELSIF p_member IS NOT NULL OR p_user IS NOT NULL OR p_dept IS NOT NULL THEN
  RAISE invalid_parameter_value;
 END IF;
 n:=public.club_task_act_v1(p_club,p_task,p_revision,p_action,p_request,p_member,p_evidence);
 IF p_action='transfer' AND NOT EXISTS(
    SELECT FROM private.task_history_v1 h JOIN private.club_task_v1 k ON k.id=h.task
    WHERE h.task=p_task AND h.revision=n AND k.dept=p_dept AND h.member=p_member AND h.recipient=p_user
      AND h.request=p_request AND h.actor=auth.uid()) THEN
  RAISE serialization_failure USING MESSAGE='task_recipient_changed';
 END IF;
 RETURN n;
END $$;
REVOKE EXECUTE ON FUNCTION public.club_task_create_v1(uuid,uuid,text,uuid,uuid,timestamptz,text),
 public.work_task_v1(uuid,text,bigint,uuid,text,uuid,timestamptz,text),
 public.club_task_act_v1(uuid,uuid,int,text,uuid,uuid,text) FROM authenticated;
REVOKE ALL ON FUNCTION public.club_task_create_v2(uuid,uuid,uuid,text,text,uuid,timestamptz,text,uuid,boolean,text,bigint),
 public.club_task_act_v2(uuid,uuid,int,text,uuid,uuid,uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.club_task_create_v2(uuid,uuid,uuid,text,text,uuid,timestamptz,text,uuid,boolean,text,bigint),
 public.club_task_act_v2(uuid,uuid,int,text,uuid,uuid,uuid,text,text) TO authenticated;
COMMIT;
