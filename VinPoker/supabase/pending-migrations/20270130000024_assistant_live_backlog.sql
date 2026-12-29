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
   ), 'live',(
     -- Current open staff tickets include carried and reopened requests.
     -- 008 permits one active ticket per peer. 090 only links a closed
     -- predecessor to its unique successor, so a chain has one active tip.
     -- Remove all handed-off offers from AI, even when already closed.
     WITH intake AS (
       SELECT i.case_id AS id,r.event_key AS source,r.queued_at AS opened_at,
         CASE WHEN r.state IN ('unknown','suppressed') OR f.value=1
           THEN 'review' ELSE 'open' END AS status
       FROM public.assistant_request_intake i JOIN public.assistant_replies r USING(event_key)
       LEFT JOIN public.assistant_feedback_events f ON f.event_key=i.event_key
         AND f.kind='resolution' AND f.received_at<=cutoff
       WHERE r.club_id=p_club AND r.queued_at<=cutoff
         AND NOT EXISTS(SELECT FROM public.assistant_support_cases s
           WHERE s.offer_key=i.event_key AND s.club_id=p_club AND s.opened_at<=cutoff)
         AND NOT EXISTS(SELECT FROM public.assistant_verified_cases v
           WHERE v.event_key=i.event_key AND f.value=1 AND r.state='accepted'
             AND r.finished_at BETWEEN r.queued_at AND f.received_at)
     ), totals AS (
       SELECT count(*) FILTER(WHERE status='open') AS ai,
         count(*) FILTER(WHERE status='review') AS review,
         (SELECT count(*) FROM cases) AS staff,
         coalesce(jsonb_agg(to_jsonb(i) ORDER BY opened_at,id),'[]') AS requests
       FROM intake i
     )
     SELECT jsonb_build_object('total',staff+ai,'staff',staff,'ai',ai,
       'review',review,'requests',requests) FROM totals
   )) ELSE '{}'::jsonb END
 INTO result FROM pending p;
 RETURN result;
END $$;
COMMIT;
