-- New Owner snapshots only. Keep prior revisions, verified cases and work evidence.
BEGIN;
DO $$ BEGIN
 IF (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex') FROM pg_proc
     WHERE oid='public.assistant_snapshot_verified_cases()'::regprocedure)
     IS DISTINCT FROM '3964c51c1721bcb1fb3853628f1ce2a61a04e59f4743fcf06bd5af03434c89eb' THEN RAISE EXCEPTION 'verified case definition drift'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.assistant_snapshot_verified_cases() RETURNS trigger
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
COMMIT;
