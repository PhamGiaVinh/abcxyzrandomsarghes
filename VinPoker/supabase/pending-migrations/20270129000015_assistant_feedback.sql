-- Rollback: stop feedback buttons, revoke RPC and disable snapshot trigger. Preserve votes.
BEGIN;
CREATE TABLE public.assistant_feedback_events(
 event_key text REFERENCES public.assistant_replies(event_key),
 kind text NOT NULL CHECK(kind IN ('resolution','rating')),
 value smallint NOT NULL,
 received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(event_key,kind),
 CHECK(CASE WHEN kind='resolution' THEN value IN (0,1) ELSE value BETWEEN 1 AND 5 END)
);
ALTER TABLE public.assistant_feedback_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_feedback_events FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_feedback(p_club uuid,p_bot bigint,p_chat bigint,p_message bigint,p_vote text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE k text;
BEGIN
 IF p_vote IS NULL OR p_vote NOT IN ('yes','no','1','2','3','4','5') THEN RETURN false; END IF;
 SELECT min(r.event_key) INTO k FROM public.assistant_replies r
 JOIN public.clubs c ON c.id=r.club_id AND c.status='approved'
 WHERE r.club_id=p_club AND r.chat_id=p_chat AND split_part(r.event_key,':',1)=p_bot::text
 AND r.message_id=p_message AND r.state='accepted' AND NOT r.needs_staff
 AND r.clarification IS NULL AND r.support_outcome IS NULL AND jsonb_array_length(r.sources)>0
 AND r.finished_at BETWEEN statement_timestamp()-interval '7 days' AND statement_timestamp()
 HAVING count(*)=1;
 IF k IS NULL THEN RETURN false; END IF;
 INSERT INTO public.assistant_feedback_events(event_key,kind,value)
 VALUES(k,CASE WHEN p_vote IN ('yes','no') THEN 'resolution' ELSE 'rating' END,
 CASE p_vote WHEN 'yes' THEN 1 WHEN 'no' THEN 0 ELSE p_vote::smallint END)
 ON CONFLICT DO NOTHING;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.assistant_feedback(uuid,bigint,bigint,bigint,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_feedback(uuid,bigint,bigint,bigint,text) TO service_role;

-- Group by time of feedback, independent of the answer cohort.
CREATE FUNCTION public.assistant_snapshot_feedback() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE summary jsonb;
BEGIN
 SELECT jsonb_build_object(
 'resolved',coalesce(jsonb_agg(f.event_key ORDER BY f.event_key) FILTER(WHERE kind='resolution' AND value=1),'[]'),
 'unresolved',coalesce(jsonb_agg(f.event_key ORDER BY f.event_key) FILTER(WHERE kind='resolution' AND value=0),'[]'),
 'ratings',coalesce(jsonb_object_agg(f.event_key,value) FILTER(WHERE kind='rating'),'{}'),
 'csat',round(avg(value) FILTER(WHERE kind='rating'),2)) INTO summary
 FROM public.assistant_feedback_events f JOIN public.assistant_replies r USING(event_key)
 WHERE r.club_id=NEW.club_id AND f.received_at>=(NEW.report->>'start')::timestamptz
 AND f.received_at<(NEW.report->>'endExclusive')::timestamptz;
 NEW.report:=NEW.report||jsonb_build_object('feedback',summary);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_feedback() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_feedback BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_feedback();
COMMIT;
