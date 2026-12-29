-- After 133. Rollback: disable assistant_record_handoff_evidence on
-- assistant_owner_support_days. Retain prior evidence with its revision.
BEGIN;
CREATE TABLE public.assistant_handoff_evidence (
 club_id uuid NOT NULL, business_day date NOT NULL, revision integer NOT NULL,
 ticket uuid NOT NULL, request_id uuid NOT NULL,
 offer_key text, decision_key text,
 PRIMARY KEY (club_id,business_day,revision,ticket),
 FOREIGN KEY (club_id,business_day,revision)
 REFERENCES public.assistant_owner_support_days(club_id,business_day,revision),
 CHECK ((offer_key IS NULL)=(decision_key IS NULL))
);
ALTER TABLE public.assistant_handoff_evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_handoff_evidence FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_handoff_snapshot() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 -- A missing pair means unreconciled. Never infer consent from chat proximity.
 INSERT INTO public.assistant_handoff_evidence
   (club_id,business_day,revision,ticket,request_id,offer_key,decision_key)
 SELECT NEW.club_id,NEW.business_day,NEW.revision,k.ticket::uuid,k.root::uuid,
   pair.offer_key,pair.decision_key
 FROM jsonb_each_text(NEW.report->'staffRequestRoots') k(ticket,root)
 LEFT JOIN LATERAL (
   SELECT c.offer_key,c.decision_key
   FROM public.assistant_support_cases c
   JOIN public.assistant_replies o ON o.event_key=c.offer_key
   JOIN public.assistant_replies d ON d.event_key=c.decision_key AND d.offer_key=o.event_key
   WHERE c.id=k.ticket::uuid AND c.club_id=NEW.club_id
     AND o.club_id=c.club_id AND d.club_id=c.club_id
     AND o.chat_id=c.chat_id AND d.chat_id=c.chat_id
     AND split_part(o.event_key,':',1)=c.bot_id::text
     AND split_part(d.event_key,':',1)=c.bot_id::text
     AND o.needs_staff AND o.state='accepted' AND d.support_outcome='waiting'
     AND o.finished_at<=d.queued_at AND d.queued_at<=c.opened_at
     AND c.opened_at<(NEW.report->>'endExclusive')::timestamptz
 ) pair ON true;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_handoff_snapshot() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_record_handoff_evidence AFTER INSERT ON public.assistant_owner_support_days
FOR EACH ROW WHEN (jsonb_typeof(NEW.report->'staffRequestRoots')='object')
EXECUTE FUNCTION public.assistant_handoff_snapshot();
COMMIT;
