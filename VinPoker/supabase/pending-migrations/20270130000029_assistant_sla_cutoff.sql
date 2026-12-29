-- First response status of open staff tickets immediately before the operating cutoff.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_sla_cutoff() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz;
 tickets jsonb:=(NEW.report#>'{sources,waiting}')||(NEW.report#>'{sources,assigned}');
 evidence jsonb;
BEGIN
 NEW.report:=NEW.report-'slaAtClose';
 IF hi IS NULL OR tickets IS NULL THEN RETURN NEW; END IF;
 WITH cases AS MATERIALIZED (
   SELECT c.id,c.opened_at AS opened,coalesce(t.dept,'support') AS dept,
     r.revision,public.assistant_sla_due(c.opened_at,r) AS due,
     o.request_id AS reply,o.finished_at AS at
   FROM jsonb_array_elements_text(tickets) k(id)
   JOIN public.assistant_support_cases c ON c.id=k.id::uuid AND c.club_id=NEW.club_id AND c.opened_at<hi
   LEFT JOIN public.assistant_sla_routes t ON t.case_id=c.id AND t.routed_at<hi
   LEFT JOIN LATERAL (
     SELECT s.* FROM public.assistant_sla_rules s
     WHERE s.club_id=c.club_id AND s.dept=coalesce(t.dept,'support') AND s.effective_at<=c.opened_at
     ORDER BY s.revision DESC LIMIT 1
   ) r ON true
   LEFT JOIN LATERAL (
     SELECT s.request_id,s.finished_at FROM public.assistant_staff_outbox s
     WHERE s.case_id=c.id AND s.state='accepted' AND s.message_id>0 AND s.queued_at>=c.opened_at
       AND s.finished_at>=s.queued_at AND s.finished_at<hi
     ORDER BY s.finished_at,s.request_id LIMIT 1
   ) o ON true
 ), groups AS (
   SELECT dept,jsonb_build_object(
     'late',count(*) FILTER(WHERE reply IS NULL AND due<hi),
     'within',count(*) FILTER(WHERE reply IS NULL AND due>=hi),
     'unrated',count(*) FILTER(WHERE reply IS NULL AND due IS NULL),
     'replied',count(reply)) AS totals
   FROM cases GROUP BY dept
 )
 SELECT jsonb_build_object('cases',coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.due NULLS LAST,c.id),'[]'),
   'counts',coalesce((SELECT jsonb_object_agg(dept,totals) FROM groups),'{}'))
 INTO evidence FROM cases c HAVING count(DISTINCT c.id)=jsonb_array_length(tickets);
 IF evidence IS NOT NULL THEN NEW.report:=NEW.report||jsonb_build_object('slaAtClose',evidence); END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_sla_cutoff() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_sla_cutoff BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_sla_cutoff();

ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_sla_cutoff;
REVOKE ALL ON FUNCTION public.assistant_claim_before_sla_cutoff(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; totals jsonb;
BEGIN
 job:=public.assistant_claim_before_sla_cutoff(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report#>'{slaAtClose,counts}' INTO STRICT totals FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF totals IS NULL THEN RETURN job; END IF;
 RETURN job||jsonb_build_object('slaAtClose',totals);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
