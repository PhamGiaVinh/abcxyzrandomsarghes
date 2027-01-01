-- Pending after 4852. Preserve grants and all recorded revisions.
-- Resolve current directory names only for exact active identities in the managed department.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004866') OR
 NOT EXISTS(SELECT FROM pg_proc WHERE oid='public.club_task_board_v1(uuid)'::regprocedure
   AND prosecdef AND provolatile='s'
   AND encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')='c78d802b2bb161f57807ee120a1b0edff1ef72dfcab16a8ff25dad37cea2c23b'
   AND has_function_privilege('authenticated',oid,'EXECUTE')
   AND NOT has_function_privilege('anon',oid,'EXECUTE'))
 THEN RAISE EXCEPTION 'task_board_catalog_drift'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.club_task_board_v1(p_club uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid();owner boolean;
BEGIN
 SELECT owner_id=a INTO owner FROM public.clubs WHERE id=p_club;
 IF a IS NULL OR (owner IS NOT TRUE AND NOT EXISTS(SELECT FROM private.task_people_v1 WHERE club_id=p_club AND user_id=a)) THEN RAISE insufficient_privilege; END IF;
 RETURN jsonb_build_object('club',p_club,'owner',owner,
 'people',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.id,'user',m.user_id,'name',m.full_name,'dept',m.dept,
  'leads',CASE WHEN owner THEN (SELECT coalesce(jsonb_agg(g.dept),'[]') FROM private.task_lead_v1 g WHERE g.member=m.id AND g.actor=m.user_id AND g.club_id=p_club AND g.owner_id=a) ELSE '[]'::jsonb END)
  ORDER BY m.full_name,m.id),'[]') FROM private.task_people_v1 m WHERE m.club_id=p_club AND private.task_manager_v1(p_club,m.dept,a)),
 'tasks',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',k.id,'code',k.code,'description',k.description,'priority',k.priority,
  'due',k.due_at,'dept',k.dept,'member',h.member,'name',m.full_name,'revision',h.revision,'state',h.state,'mine',m.user_id IS NOT DISTINCT FROM a,
  'manager',private.task_manager_v1(p_club,k.dept,a),'history',(SELECT jsonb_agg(jsonb_build_object('action',e.action,'at',e.at_time,
  'actor',e.actor,'evidence',e.evidence)
    || CASE WHEN e.action IN ('create','transfer') AND private.task_manager_v1(p_club,k.dept,a)
      THEN coalesce((
        SELECT jsonb_build_object('recipientName',person.full_name,'recipientMember',person.id)
        FROM private.task_people_v1 person
        WHERE person.club_id=k.club_id AND person.dept=k.dept
          AND person.id=e.member AND person.user_id=e.recipient),
        jsonb_build_object('recipientName',NULL,'recipientMember',NULL))
      ELSE '{}'::jsonb END ORDER BY e.revision) FROM private.task_history_v1 e WHERE e.task=k.id))
  ORDER BY k.created_at DESC,k.id),'[]') FROM private.club_task_v1 k
  JOIN LATERAL (SELECT * FROM private.task_history_v1 WHERE task=k.id ORDER BY revision DESC LIMIT 1) h ON true
  LEFT JOIN private.task_people_v1 m ON m.club_id=p_club AND m.id=h.member AND m.user_id=h.recipient AND m.dept=k.dept
  WHERE k.club_id=p_club AND (m.user_id=a OR private.task_manager_v1(p_club,k.dept,a))));
END $$;
COMMIT;
