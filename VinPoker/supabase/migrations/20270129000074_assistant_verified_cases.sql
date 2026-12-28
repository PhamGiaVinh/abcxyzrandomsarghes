-- New snapshots only. Disable assistant_capture_verified_cases and restore the
-- RPC bodies from 73 for rollback. Preserve case IDs and effort evidence.
BEGIN;
CREATE TABLE public.assistant_verified_cases(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 event_key text NOT NULL UNIQUE REFERENCES public.assistant_replies(event_key)
);
ALTER TABLE public.assistant_verified_cases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_verified_cases FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE public.assistant_verified_work(
 case_id uuid PRIMARY KEY REFERENCES public.assistant_verified_cases(id),
 kind text NOT NULL CHECK(kind IN ('faq','registration','room','ride','food','other')),
 complexity smallint NOT NULL CHECK(complexity BETWEEN 1 AND 3),
 handling integer NOT NULL CHECK(handling>=0), rework integer NOT NULL CHECK(rework>=0),
 actor uuid NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.assistant_verified_work ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_verified_work FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX assistant_reply_peer_time ON public.assistant_replies(club_id,chat_id,queued_at);
CREATE FUNCTION public.assistant_snapshot_verified_cases() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE eligible text[]; evidence jsonb;
BEGIN
 IF NEW.report#>'{feedback,resolved}' IS NULL THEN RETURN NEW; END IF;
 SELECT array_agg(r.event_key) INTO eligible
 FROM jsonb_array_elements_text(NEW.report#>'{feedback,resolved}') k(id)
 JOIN public.assistant_replies r ON r.event_key=k.id AND r.club_id=NEW.club_id
 JOIN public.assistant_feedback_events f ON f.event_key=r.event_key AND f.kind='resolution' AND f.value=1
 WHERE r.state='accepted' AND NOT r.needs_staff AND r.support_outcome IS NULL AND r.clarification IS NULL
 AND r.finished_at BETWEEN r.queued_at AND f.received_at AND jsonb_array_length(r.sources)=1
 AND NOT EXISTS(SELECT FROM public.assistant_support_cases c WHERE c.club_id=r.club_id AND c.chat_id=r.chat_id
 AND c.bot_id::text=split_part(r.event_key,':',1) AND c.opened_at<(NEW.report->>'endExclusive')::timestamptz
 AND (c.closed_at IS NULL OR c.closed_at>=r.queued_at))
 AND NOT EXISTS(SELECT FROM public.assistant_replies x
 JOIN public.assistant_feedback_events y ON y.event_key=x.event_key AND y.kind='resolution'
 WHERE x.club_id=r.club_id AND x.chat_id=r.chat_id AND x.event_key<>r.event_key
 AND split_part(x.event_key,':',1)=split_part(r.event_key,':',1)
 AND x.queued_at<=f.received_at AND y.received_at>=r.queued_at
 AND y.received_at<(NEW.report->>'endExclusive')::timestamptz);
 INSERT INTO public.assistant_verified_cases(event_key) SELECT unnest(eligible) ON CONFLICT DO NOTHING;
 SELECT coalesce(jsonb_object_agg(id,event_key),'{}') INTO evidence FROM public.assistant_verified_cases WHERE event_key=ANY(eligible);
 NEW.report:=NEW.report||jsonb_build_object('verifiedCases',evidence);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_verified_cases() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_verified_cases BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_verified_cases();
CREATE OR REPLACE FUNCTION public.assistant_record_work(p_club uuid,p_id uuid,p_kind text,p_complexity integer,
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
 IF EXISTS(SELECT FROM public.assistant_verified_cases v JOIN public.assistant_replies r USING(event_key)
 WHERE v.id=p_id AND r.club_id=p_club) AND p_locale IS NULL THEN
   INSERT INTO public.assistant_verified_work(case_id,kind,complexity,handling,rework,actor)
   VALUES(p_id,p_kind,p_complexity,p_seconds,p_rework,auth.uid()) ON CONFLICT DO NOTHING;
   RETURN EXISTS(SELECT FROM public.assistant_verified_work WHERE case_id=p_id AND actor=auth.uid()
    AND kind=p_kind AND complexity=p_complexity AND handling=p_seconds AND rework=p_rework);
 END IF;
 PERFORM 1 FROM public.assistant_support_cases c WHERE c.id=p_id AND c.club_id=p_club AND c.state='closed'
 AND NOT coalesce((to_jsonb(c)->>'closed_for_relink')::boolean,false) FOR SHARE;
 IF NOT FOUND OR p_locale IS NOT NULL THEN RAISE insufficient_privilege; END IF;
 INSERT INTO public.assistant_case_work(case_id,kind,complexity,handling,rework,actor)
 VALUES(p_id,p_kind,p_complexity,p_seconds,p_rework,auth.uid()) ON CONFLICT DO NOTHING;
 RETURN EXISTS(SELECT FROM public.assistant_case_work WHERE case_id=p_id AND actor=auth.uid()
 AND kind=p_kind AND complexity=p_complexity AND handling=p_seconds AND rework=p_rework);
END $$;

CREATE OR REPLACE FUNCTION public.assistant_work_report(p_club uuid,p_day date,p_revision integer,p_from date,p_until date)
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
REVOKE ALL ON FUNCTION public.assistant_record_work(uuid,uuid,text,integer,integer,integer,date,text),
 public.assistant_work_report(uuid,date,integer,date,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_record_work(uuid,uuid,text,integer,integer,integer,date,text),
 public.assistant_work_report(uuid,date,integer,date,date) TO authenticated;
COMMIT;
