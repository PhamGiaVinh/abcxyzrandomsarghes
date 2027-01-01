-- New Owner snapshots only. Keep prior revisions, verified cases and work evidence.
BEGIN;
DO $$ BEGIN
 IF (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex') FROM pg_proc
     WHERE oid='public.assistant_snapshot_verified_cases()'::regprocedure)
     IS DISTINCT FROM 'a6859a88302436748339b61c3c961631bce10370750be778bd267919571b4a78' THEN RAISE EXCEPTION 'verified case definition drift'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.assistant_snapshot_verified_cases() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE eligible text[]; evidence jsonb;
BEGIN
 NEW.report:=NEW.report-'verifiedSources';
 IF NEW.report#>'{feedback,resolved}' IS NULL THEN RETURN NEW; END IF;
 SELECT array_agg(r.event_key) INTO eligible
 FROM jsonb_array_elements_text(NEW.report#>'{feedback,resolved}') k(id)
 JOIN public.assistant_replies r ON r.event_key=k.id AND r.club_id=NEW.club_id
 JOIN public.assistant_feedback_events f ON f.event_key=r.event_key AND f.kind='resolution' AND f.value=1
 WHERE r.state='accepted' AND NOT r.needs_staff AND r.support_outcome IS NULL AND r.clarification IS NULL
 AND r.finished_at BETWEEN r.queued_at AND f.received_at AND (jsonb_array_length(r.sources)=1 OR (
   -- A single confirmed standalone request may cite several approved revisions.
   -- Use evidence at delivery, never the current FAQ or the number of articles as case count.
   jsonb_array_length(r.sources) BETWEEN 2 AND 5 AND r.feedback_invited IS TRUE AND r.message_id>0
   AND EXISTS(SELECT FROM public.assistant_request_intake i WHERE i.event_key=r.event_key)
   AND f.received_at>=(NEW.report->>'start')::timestamptz
   AND f.received_at<(NEW.report->>'endExclusive')::timestamptz
   AND (SELECT count(DISTINCT v.article_id) FROM jsonb_array_elements(r.sources) s(ref)
     JOIN public.assistant_faq_versions v ON v.club_id=r.club_id AND v.locale=r.locale
       AND v.article_id=s.ref->>'id' AND to_jsonb(v.revision)=s.ref->'version'
       AND v.topic<>'withdraw')=jsonb_array_length(r.sources)
 ))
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
 SELECT coalesce(jsonb_object_agg(r.event_key,r.sources),'{}') INTO evidence
 FROM public.assistant_replies r WHERE r.club_id=NEW.club_id AND r.event_key=ANY(eligible)
 AND jsonb_array_length(r.sources)>1;
 NEW.report:=NEW.report||jsonb_build_object('verifiedSources',evidence);
 RETURN NEW;
END $$;
COMMIT;
