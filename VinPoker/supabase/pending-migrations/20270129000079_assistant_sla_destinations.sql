-- Rollback: revoke route and restore queue from 78. Keep audit rows.
BEGIN;
CREATE OR REPLACE FUNCTION public.assistant_sla_route(p_club uuid,p_case uuid,p_dept text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE started timestamptz;
BEGIN
 PERFORM public.assistant_check_agent(p_club);
 SELECT opened_at INTO started FROM public.assistant_support_cases
 WHERE club_id=p_club AND id=p_case AND state<>'closed' FOR UPDATE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 IF EXISTS(SELECT FROM public.assistant_sla_routes WHERE case_id=p_case) THEN
 RETURN EXISTS(SELECT FROM public.assistant_sla_routes WHERE case_id=p_case AND dept=p_dept);
 END IF;
 IF EXISTS(SELECT FROM public.assistant_staff_outbox WHERE case_id=p_case AND state IN ('sending','accepted')) THEN RETURN false; END IF;
 IF NOT coalesce((SELECT enabled FROM public.assistant_sla_rules WHERE club_id=p_club AND dept=p_dept
 AND effective_at<=started ORDER BY revision DESC LIMIT 1),false) THEN RAISE invalid_parameter_value; END IF;
 INSERT INTO public.assistant_sla_routes(case_id,dept,actor) VALUES(p_case,p_dept,auth.uid()) ON CONFLICT DO NOTHING;
 RETURN EXISTS(SELECT FROM public.assistant_sla_routes WHERE case_id=p_case AND dept=p_dept);
END $$;

CREATE OR REPLACE FUNCTION public.assistant_sla_queue(p_club uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cutoff timestamptz:=statement_timestamp(); result jsonb;
BEGIN
 PERFORM public.assistant_check_agent(p_club);
 WITH pending AS MATERIALIZED (
 SELECT c.id,coalesce(t.dept,'support') AS dept,c.opened_at,r.revision,r.zone,
 public.assistant_sla_due(c.opened_at,r) AS due,
 CASE WHEN t.case_id IS NULL AND NOT EXISTS(SELECT FROM public.assistant_staff_outbox o
 WHERE o.case_id=c.id AND o.state IN ('sending','accepted')) THEN ARRAY(
 SELECT options.dept FROM (SELECT DISTINCT ON (s.dept) s.dept,s.enabled FROM public.assistant_sla_rules s
 WHERE s.club_id=c.club_id AND s.effective_at<=c.opened_at AND s.dept<>'support'
 ORDER BY s.dept,s.revision DESC) options WHERE options.enabled ORDER BY options.dept)
 ELSE ARRAY[]::text[] END AS destinations
 FROM public.assistant_support_cases c LEFT JOIN public.assistant_sla_routes t ON t.case_id=c.id
 LEFT JOIN LATERAL (SELECT * FROM public.assistant_sla_rules s
 WHERE s.club_id=c.club_id AND s.dept=coalesce(t.dept,'support') AND s.effective_at<=c.opened_at
 ORDER BY revision DESC LIMIT 1) r ON true
 WHERE c.club_id=p_club AND c.state<>'closed' AND c.opened_at<=cutoff
 AND NOT EXISTS(SELECT FROM public.assistant_staff_outbox o WHERE o.case_id=c.id AND o.state='accepted'
 AND o.message_id>0 AND o.queued_at>=c.opened_at AND o.finished_at BETWEEN o.queued_at AND cutoff)
 )
 SELECT coalesce(jsonb_agg(to_jsonb(p)||jsonb_build_object('overdue',due<cutoff)
 ORDER BY due NULLS LAST,id),'[]') INTO result FROM pending p;
 RETURN jsonb_build_object('club',p_club,'asOf',cutoff,'pending',result);
END $$;
COMMIT;
