-- Rollback: restore claim from 94 and owner report from 74. Retain evidence.
BEGIN;
-- Same matched median as migration 74, shared by two independently authorized callers.
CREATE FUNCTION public.assistant_compute_work(p_club uuid,p_day date,p_revision integer,p_from date,p_until date)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE snap jsonb; result jsonb;
BEGIN
 IF p_from IS NULL OR p_until IS NULL OR NOT isfinite(p_from) OR NOT isfinite(p_until)
 OR p_from>p_until OR p_until>=p_day THEN RAISE invalid_parameter_value; END IF;
 SELECT report INTO STRICT snap FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=p_day AND revision=p_revision;
 WITH cases AS (
 SELECT c.id,r.locale,w.kind,w.complexity,w.handling,w.rework
 FROM jsonb_array_elements_text(snap#>'{sources,closed}') s(id)
 JOIN public.assistant_support_cases c ON c.id=s.id::uuid AND c.club_id=p_club
 JOIN public.assistant_replies r ON r.event_key=c.offer_key AND r.club_id=c.club_id
 LEFT JOIN public.assistant_case_work w ON w.case_id=c.id
 WHERE NOT coalesce((to_jsonb(c)->>'closed_for_relink')::boolean,false)
 UNION ALL
 SELECT v.id,r.locale,w.kind,w.complexity,w.handling,w.rework
 FROM jsonb_each_text(snap->'verifiedCases') s(id,event_key)
 JOIN public.assistant_verified_cases v ON v.id=s.id::uuid AND v.event_key=s.event_key
 JOIN public.assistant_replies r ON r.event_key=v.event_key AND r.club_id=p_club
 LEFT JOIN public.assistant_verified_work w ON w.case_id=v.id
 ), refs AS (
 SELECT kind,locale,complexity,count(*) AS n,
 (percentile_cont(0.5) WITHIN GROUP(ORDER BY seconds))::numeric AS median,
 array_agg(sample_id ORDER BY sample_id) AS samples
 FROM public.assistant_work_samples WHERE club_id=p_club AND worked_on BETWEEN p_from AND p_until
 GROUP BY kind,locale,complexity
 ), measured AS (
 SELECT c.*,b.n,b.samples,b.median,b.median-c.handling-c.rework AS saved
 FROM cases c LEFT JOIN refs b USING(kind,locale,complexity)
 )
 SELECT jsonb_build_object('club',p_club,'day',p_day,'revision',p_revision,'from',p_from,'until',p_until,
 'cases',coalesce(jsonb_agg(to_jsonb(m) ORDER BY id),'[]'),
 'savedSeconds',CASE WHEN count(saved)=count(*) AND count(*)=(snap->>'closed')::int-
 coalesce(jsonb_array_length(snap->'closedForRelink'),0)+(SELECT count(*) FROM jsonb_object_keys(snap->'verifiedCases')) THEN sum(saved) END)
 INTO result FROM measured m;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.assistant_compute_work(uuid,date,integer,date,date) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.assistant_work_report(p_club uuid,p_day date,p_revision integer,p_from date,p_until date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 RETURN public.assistant_compute_work(p_club,p_day,p_revision,p_from,p_until);
END $$;
CREATE TABLE public.assistant_delivery_effort(
 attempt uuid PRIMARY KEY REFERENCES public.assistant_owner_deliveries(attempt), evidence jsonb NOT NULL
);
ALTER TABLE public.assistant_delivery_effort ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_delivery_effort FROM PUBLIC,anon,authenticated,service_role;

ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_effort;
REVOKE ALL ON FUNCTION public.assistant_claim_before_effort(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; d date; rev integer; work_report jsonb; sample_count bigint;
BEGIN
 job:=public.assistant_claim_before_effort(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 d:=(job->>'day')::date;
 rev:=(job->>'revision')::integer;
 IF NOT EXISTS(SELECT FROM public.assistant_owner_support_days
   WHERE club_id=p_club AND business_day=d AND revision=rev AND report ? 'verifiedCases')
 THEN RETURN job; END IF;
 work_report:=public.assistant_compute_work(p_club,d,rev,d-30,d-1);
 INSERT INTO public.assistant_delivery_effort VALUES((job->>'attempt')::uuid,work_report);
 IF work_report->>'savedSeconds' IS NULL THEN RETURN job; END IF;
 SELECT count(DISTINCT sample.id) INTO sample_count
 FROM jsonb_array_elements(work_report->'cases') c
 CROSS JOIN LATERAL jsonb_array_elements_text(c->'samples') sample(id);
 RETURN job||jsonb_build_object('effort',jsonb_build_object(
   'savedSeconds',work_report->'savedSeconds','cases',jsonb_array_length(work_report->'cases'),'samples',sample_count));
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
