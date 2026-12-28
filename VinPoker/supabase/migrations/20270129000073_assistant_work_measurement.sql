-- Owner-attested active work, never inferred from open/close elapsed time.
-- Revoke both RPCs for rollback. Keep measurements and original reports.
BEGIN;
CREATE TABLE public.assistant_work_samples(
 club_id uuid NOT NULL REFERENCES public.clubs(id), sample_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('faq','registration','room','ride','food','other')),
 locale text NOT NULL CHECK(locale IN ('vi','en','zh-CN','ja','ko','th')),
 complexity smallint NOT NULL CHECK(complexity BETWEEN 1 AND 3),
 worked_on date NOT NULL CHECK(isfinite(worked_on)), seconds integer NOT NULL CHECK(seconds>0),
 actor uuid NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(club_id,sample_id)
);
CREATE INDEX assistant_work_reference ON public.assistant_work_samples(club_id,kind,locale,complexity,worked_on);
CREATE TABLE public.assistant_case_work(
 case_id uuid PRIMARY KEY REFERENCES public.assistant_support_cases(id),
 kind text NOT NULL CHECK(kind IN ('faq','registration','room','ride','food','other')),
 complexity smallint NOT NULL CHECK(complexity BETWEEN 1 AND 3),
 handling integer NOT NULL CHECK(handling>=0), rework integer NOT NULL CHECK(rework>=0),
 actor uuid NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.assistant_case_work ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assistant_work_samples ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_case_work,public.assistant_work_samples FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_record_work(p_club uuid,p_id uuid,p_kind text,p_complexity integer,
 p_seconds integer,p_rework integer,p_reference_day date,p_locale text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 IF p_reference_day IS NOT NULL THEN
   IF p_rework IS NOT NULL OR p_reference_day>current_date THEN RAISE invalid_parameter_value; END IF;
   INSERT INTO public.assistant_work_samples(club_id,sample_id,kind,locale,complexity,worked_on,seconds,actor)
   VALUES(p_club,p_id,p_kind,p_locale,p_complexity,p_reference_day,p_seconds,auth.uid()) ON CONFLICT DO NOTHING;
   RETURN EXISTS(SELECT FROM public.assistant_work_samples WHERE club_id=p_club AND sample_id=p_id AND actor=auth.uid()
    AND kind=p_kind AND locale=p_locale AND complexity=p_complexity AND worked_on=p_reference_day AND seconds=p_seconds);
 END IF;
 PERFORM 1 FROM public.assistant_support_cases c WHERE c.id=p_id AND c.club_id=p_club AND c.state='closed'
 AND NOT coalesce((to_jsonb(c)->>'closed_for_relink')::boolean,false) FOR SHARE;
 IF NOT FOUND OR p_locale IS NOT NULL THEN RAISE insufficient_privilege; END IF;
 INSERT INTO public.assistant_case_work(case_id,kind,complexity,handling,rework,actor)
 VALUES(p_id,p_kind,p_complexity,p_seconds,p_rework,auth.uid()) ON CONFLICT DO NOTHING;
 RETURN EXISTS(SELECT FROM public.assistant_case_work WHERE case_id=p_id AND actor=auth.uid()
 AND kind=p_kind AND complexity=p_complexity AND handling=p_seconds AND rework=p_rework);
END $$;

CREATE FUNCTION public.assistant_work_report(p_club uuid,p_day date,p_revision integer,p_from date,p_until date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE snap jsonb; result jsonb;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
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
 coalesce(jsonb_array_length(snap->'closedForRelink'),0) THEN sum(saved) END)
 INTO result FROM measured m;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.assistant_record_work(uuid,uuid,text,integer,integer,integer,date,text),
 public.assistant_work_report(uuid,date,integer,date,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_record_work(uuid,uuid,text,integer,integer,integer,date,text),
 public.assistant_work_report(uuid,date,integer,date,date) TO authenticated;
COMMIT;
