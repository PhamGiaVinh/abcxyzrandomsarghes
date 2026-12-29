-- A single statement keeps the owner backlog and first-response queue consistent.
BEGIN;
CREATE OR REPLACE FUNCTION public.assistant_sla_queue(p_club uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cutoff timestamptz:=statement_timestamp(); result jsonb; is_owner boolean;
BEGIN
 is_owner:=public.assistant_check_agent(p_club);
 WITH cases AS MATERIALIZED (
   SELECT c.id,c.state,c.opened_at,c.club_id,coalesce(t.dept,'support') AS dept,
     t.case_id IS NOT NULL AS routed,
     (SELECT min(o.finished_at) FROM public.assistant_staff_outbox o
      WHERE o.case_id=c.id AND o.state='accepted' AND o.message_id>0
      AND o.queued_at>=c.opened_at AND o.finished_at BETWEEN o.queued_at AND cutoff) AS first_at
   FROM public.assistant_support_cases c
   LEFT JOIN public.assistant_sla_routes t ON t.case_id=c.id
   WHERE c.club_id=p_club AND c.state<>'closed' AND c.opened_at<=cutoff
 ), pending AS (
   SELECT c.id,c.dept,c.opened_at,r.revision,r.zone,public.assistant_sla_due(c.opened_at,r) AS due,
     CASE WHEN NOT c.routed AND NOT EXISTS(SELECT FROM public.assistant_staff_outbox o
       WHERE o.case_id=c.id AND o.state IN ('sending','accepted')) THEN ARRAY(
       SELECT options.dept FROM (SELECT DISTINCT ON (s.dept) s.dept,s.enabled FROM public.assistant_sla_rules s
       WHERE s.club_id=c.club_id AND s.effective_at<=c.opened_at AND s.dept<>'support'
       ORDER BY s.dept,s.revision DESC) options WHERE options.enabled ORDER BY options.dept)
     ELSE ARRAY[]::text[] END AS destinations
   FROM cases c LEFT JOIN LATERAL (SELECT * FROM public.assistant_sla_rules s
     WHERE s.club_id=c.club_id AND s.dept=c.dept AND s.effective_at<=c.opened_at
     ORDER BY revision DESC LIMIT 1) r ON true
   WHERE c.first_at IS NULL
 )
 SELECT jsonb_build_object('club',p_club,'asOf',cutoff,'pending',
   coalesce(jsonb_agg(to_jsonb(p)||jsonb_build_object('overdue',due<cutoff) ORDER BY due NULLS LAST,id),'[]'))
   || CASE WHEN is_owner THEN jsonb_build_object('openCases',(
     SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'dept',c.dept,'state',c.state,
       'opened_at',c.opened_at,'first_at',c.first_at) ORDER BY c.opened_at,c.id),'[]') FROM cases c
   ), 'unknownStaff',(
     SELECT coalesce(jsonb_agg(jsonb_build_object('ticket',c.id,'request',o.request_id,
       'at',o.finished_at) ORDER BY o.finished_at,o.request_id),'[]')
     FROM cases c JOIN public.assistant_staff_outbox o ON o.case_id=c.id
     WHERE o.state='unknown' AND o.message_id IS NULL
       AND o.queued_at>=c.opened_at AND o.finished_at BETWEEN o.queued_at AND cutoff
   )) ELSE '{}'::jsonb END
 INTO result FROM pending p;
 RETURN result;
END $$;
COMMIT;
