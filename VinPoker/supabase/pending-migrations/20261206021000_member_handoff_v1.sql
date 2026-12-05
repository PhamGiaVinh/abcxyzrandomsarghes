-- V03 CRITICAL preparation, not catalog-promoted or remotely applied.
-- Requires the exact reviewed member-card actor/session helper from V03.
-- target_shift is a handoff label, never attendance/payroll/schedule truth.
BEGIN;
CREATE TABLE public.member_handoff_tasks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 club_id uuid NOT NULL REFERENCES public.clubs(id),
 member_id uuid NOT NULL REFERENCES public.club_members(id),
 created_by uuid NOT NULL,
 note text NOT NULL CHECK(length(btrim(note)) BETWEEN 1 AND 2000),
 priority text NOT NULL CHECK(priority IN('normal','urgent')),
 target_shift text NOT NULL CHECK(length(btrim(target_shift)) BETWEEN 1 AND 120),
 status text NOT NULL DEFAULT 'open' CHECK(status IN('open','in_progress','done')),
 assigned_to uuid,
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 CHECK((status='open')=(assigned_to IS NULL))
);
CREATE INDEX member_handoff_member_idx ON public.member_handoff_tasks(club_id,member_id,status,created_at DESC,id);
CREATE TABLE public.member_handoff_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 task_id uuid NOT NULL REFERENCES public.member_handoff_tasks(id),
 actor_id uuid NOT NULL,
 request_id uuid NOT NULL,
 payload jsonb NOT NULL,
 receipt jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 UNIQUE(actor_id,request_id)
);
CREATE INDEX member_handoff_event_task_idx ON public.member_handoff_events(task_id,created_at,id);
ALTER TABLE public.member_handoff_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_handoff_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.member_handoff_tasks,public.member_handoff_events FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.create_member_handoff_v1(p_club_id uuid,p_member_id uuid,p_request_id uuid,p_note text,p_priority text,p_target_shift text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor uuid:=public._member_card_issuance_actor_v1(p_club_id);
 intent jsonb;prior public.member_handoff_events%ROWTYPE;task public.member_handoff_tasks%ROWTYPE;
BEGIN
 IF p_member_id IS NULL OR p_request_id IS NULL OR p_note IS NULL
 OR length(btrim(p_note)) NOT BETWEEN 1 AND 2000 OR p_priority IS NULL OR p_priority NOT IN('normal','urgent')
 OR p_target_shift IS NULL OR length(btrim(p_target_shift)) NOT BETWEEN 1 AND 120
 THEN RAISE EXCEPTION 'handoff_intent_invalid' USING ERRCODE='22023'; END IF;
 intent:=jsonb_build_object('operation','create','club_id',p_club_id,'member_id',p_member_id,
  'note',btrim(p_note),'priority',p_priority,'target_shift',btrim(p_target_shift));
 PERFORM pg_advisory_xact_lock(hashtextextended('handoff:'||actor::text||':'||p_request_id::text,0));
 PERFORM public._member_card_issuance_actor_v1(p_club_id);
 SELECT * INTO prior FROM public.member_handoff_events WHERE actor_id=actor AND request_id=p_request_id;
 IF FOUND THEN
  IF prior.payload IS DISTINCT FROM intent THEN RAISE EXCEPTION 'handoff_request_conflict' USING ERRCODE='PT409';END IF;
  RETURN prior.receipt;
 END IF;
 PERFORM 1 FROM public.club_members WHERE id=p_member_id AND club_id=p_club_id FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'handoff_member_not_found' USING ERRCODE='PT404';END IF;
 PERFORM public._member_card_issuance_actor_v1(p_club_id);
 INSERT INTO public.member_handoff_tasks(club_id,member_id,created_by,note,priority,target_shift)
 VALUES(p_club_id,p_member_id,actor,btrim(p_note),p_priority,btrim(p_target_shift)) RETURNING * INTO task;
 INSERT INTO public.member_handoff_events(task_id,actor_id,request_id,payload,receipt)
 VALUES(task.id,actor,p_request_id,intent,to_jsonb(task));
 RETURN to_jsonb(task);
END $$;

CREATE FUNCTION public.transition_member_handoff_v1(p_club_id uuid,p_member_id uuid,p_task_id uuid,p_request_id uuid,p_expected_revision integer,p_action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor uuid:=public._member_card_issuance_actor_v1(p_club_id);
 intent jsonb;prior public.member_handoff_events%ROWTYPE;task public.member_handoff_tasks%ROWTYPE;
BEGIN
 IF p_member_id IS NULL OR p_task_id IS NULL OR p_request_id IS NULL OR p_expected_revision IS NULL OR p_expected_revision<1
 OR p_action IS NULL OR p_action NOT IN('claim','release','complete')
 THEN RAISE EXCEPTION 'handoff_transition_invalid' USING ERRCODE='22023';END IF;
 intent:=jsonb_build_object('operation',p_action,'club_id',p_club_id,'member_id',p_member_id,'task_id',p_task_id,'expected_revision',p_expected_revision);
 PERFORM pg_advisory_xact_lock(hashtextextended('handoff:'||actor::text||':'||p_request_id::text,0));
 PERFORM public._member_card_issuance_actor_v1(p_club_id);
 SELECT * INTO prior FROM public.member_handoff_events WHERE actor_id=actor AND request_id=p_request_id;
 IF FOUND THEN
  IF prior.payload IS DISTINCT FROM intent THEN RAISE EXCEPTION 'handoff_request_conflict' USING ERRCODE='PT409';END IF;
  RETURN prior.receipt;
 END IF;
 SELECT * INTO task FROM public.member_handoff_tasks WHERE id=p_task_id AND club_id=p_club_id AND member_id=p_member_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'handoff_task_not_found' USING ERRCODE='PT404';END IF;
 PERFORM public._member_card_issuance_actor_v1(p_club_id);
 IF task.revision<>p_expected_revision THEN RAISE EXCEPTION 'handoff_revision_conflict' USING ERRCODE='PT409';END IF;
 IF p_action='claim' THEN
  IF task.status<>'open' THEN RAISE EXCEPTION 'handoff_already_claimed' USING ERRCODE='PT409';END IF;
  UPDATE public.member_handoff_tasks SET status='in_progress',assigned_to=actor,revision=revision+1,updated_at=clock_timestamp() WHERE id=task.id RETURNING * INTO task;
 ELSE
  IF task.assigned_to IS DISTINCT FROM actor THEN RAISE EXCEPTION 'handoff_assignee_required' USING ERRCODE='42501';END IF;
  IF task.status<>'in_progress' THEN RAISE EXCEPTION 'handoff_transition_conflict' USING ERRCODE='PT409';END IF;
  UPDATE public.member_handoff_tasks SET status=CASE WHEN p_action='complete' THEN 'done' ELSE 'open' END,
   assigned_to=CASE WHEN p_action='release' THEN NULL ELSE actor END,
   revision=revision+1,updated_at=clock_timestamp() WHERE id=task.id RETURNING * INTO task;
 END IF;
 INSERT INTO public.member_handoff_events(task_id,actor_id,request_id,payload,receipt)
 VALUES(task.id,actor,p_request_id,intent,to_jsonb(task));
 RETURN to_jsonb(task);
END $$;

CREATE FUNCTION public.list_member_handoffs_v1(p_club_id uuid,p_member_id uuid,p_cursor jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor uuid:=public._member_card_issuance_actor_v1(p_club_id);result jsonb;more boolean;
 page_offset integer:=0;list_version text;total bigint;
BEGIN
 IF p_member_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.club_members WHERE id=p_member_id AND club_id=p_club_id)
 THEN RAISE EXCEPTION 'handoff_member_not_found' USING ERRCODE='PT404';END IF;
 IF p_cursor IS NOT NULL THEN
  IF jsonb_typeof(p_cursor) IS DISTINCT FROM 'object'
   OR p_cursor->>'club_id' IS DISTINCT FROM p_club_id::text
   OR p_cursor->>'member_id' IS DISTINCT FROM p_member_id::text
   OR coalesce(p_cursor->>'version','') !~ '^[a-f0-9]{32}$'
   OR jsonb_typeof(p_cursor->'offset') IS DISTINCT FROM 'number'
   OR coalesce(p_cursor->>'offset','') !~ '^[0-9]{1,10}$'
  THEN RAISE EXCEPTION 'handoff_cursor_invalid' USING ERRCODE='22023';END IF;
  IF (p_cursor->>'offset')::numeric NOT BETWEEN 100 AND 2147483500
   OR mod((p_cursor->>'offset')::numeric,100)<>0
  THEN RAISE EXCEPTION 'handoff_cursor_invalid' USING ERRCODE='22023';END IF;
  page_offset:=(p_cursor->>'offset')::integer;
 END IF;
 -- One statement snapshot supplies BOTH the version and page. Every supported
 -- state transition increments revision; new task IDs also change this version.
 WITH scoped AS MATERIALIZED (
  SELECT t.* FROM public.member_handoff_tasks t WHERE club_id=p_club_id AND member_id=p_member_id
 ), meta AS (
  SELECT md5(coalesce(string_agg(id::text||':'||revision::text,',' ORDER BY id),'')) AS version,count(*) AS size FROM scoped
 ), shown AS (
  SELECT * FROM scoped ORDER BY (status='done'),(priority='urgent') DESC,created_at DESC,id OFFSET page_offset LIMIT 100
 ) SELECT coalesce((SELECT jsonb_agg(to_jsonb(t)||jsonb_build_object('assignee_name',(SELECT p.display_name FROM public.profiles p WHERE p.user_id=t.assigned_to),'history',(
  SELECT jsonb_agg(jsonb_build_object('id',e.id,'actor_id',e.actor_id,'actor_name',(SELECT p.display_name FROM public.profiles p WHERE p.user_id=e.actor_id),'action',e.payload->>'operation','revision',e.receipt->'revision','created_at',e.created_at) ORDER BY (e.receipt->>'revision')::integer)
  FROM public.member_handoff_events e WHERE e.task_id=t.id)) ORDER BY (t.status='done'),(t.priority='urgent') DESC,t.created_at DESC,t.id) FROM shown t),'[]'::jsonb),
  (SELECT version FROM meta),(SELECT size FROM meta) INTO result,list_version,total;
 PERFORM public._member_card_issuance_actor_v1(p_club_id);
 IF p_cursor IS NOT NULL AND p_cursor->>'version' IS DISTINCT FROM list_version
 THEN RAISE EXCEPTION 'handoff_list_changed' USING ERRCODE='PT409';END IF;
 more:=total>page_offset+100;
 RETURN jsonb_build_object('club_id',p_club_id,'member_id',p_member_id,'tasks',result,'has_more',more,'version',list_version,
  'next_cursor',CASE WHEN more THEN jsonb_build_object('club_id',p_club_id,'member_id',p_member_id,'version',list_version,'offset',page_offset+100) ELSE NULL END);
END $$;
CREATE FUNCTION public.get_member_handoff_request_v1(p_club_id uuid,p_member_id uuid,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor uuid:=public._member_card_issuance_actor_v1(p_club_id);result jsonb;
BEGIN
 SELECT e.receipt INTO result FROM public.member_handoff_events e JOIN public.member_handoff_tasks t ON t.id=e.task_id
 WHERE e.actor_id=actor AND e.request_id=p_request_id AND t.club_id=p_club_id AND t.member_id=p_member_id;
 PERFORM public._member_card_issuance_actor_v1(p_club_id);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.create_member_handoff_v1(uuid,uuid,uuid,text,text,text),public.transition_member_handoff_v1(uuid,uuid,uuid,uuid,integer,text),public.list_member_handoffs_v1(uuid,uuid,jsonb),public.get_member_handoff_request_v1(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.create_member_handoff_v1(uuid,uuid,uuid,text,text,text),public.transition_member_handoff_v1(uuid,uuid,uuid,uuid,integer,text),public.list_member_handoffs_v1(uuid,uuid,jsonb),public.get_member_handoff_request_v1(uuid,uuid,uuid) TO authenticated;
COMMIT;
