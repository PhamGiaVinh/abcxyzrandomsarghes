-- Rollback: revoke both authenticated RPCs. Never clear the reservation on review.
BEGIN;
ALTER TABLE public.assistant_campaign_attempts ADD COLUMN attempt_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;
CREATE INDEX assistant_campaign_attempts_by_club ON public.assistant_campaign_attempts(club_id,attempted_at DESC,attempt_id DESC);
CREATE TABLE public.assistant_campaign_findings(
 attempt_id uuid PRIMARY KEY REFERENCES public.assistant_campaign_attempts(attempt_id),
 actor uuid NOT NULL, checked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 outcome text NOT NULL CHECK(outcome IN ('published','partial','absent')),
 evidence_ref text NOT NULL CHECK(evidence_ref ~ '^[a-zA-Z0-9][a-zA-Z0-9._/-]{2,79}$')
);
ALTER TABLE public.assistant_campaign_findings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_campaign_findings FROM PUBLIC,anon,authenticated,service_role;

-- The provider receipt and the human observation are independent. A late receipt
-- must remain visible alongside a conflicting observation.
CREATE FUNCTION public.assistant_campaign_delivery_list(p_club uuid,p_history boolean,p_before uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE cutoff timestamptz;
BEGIN
 IF p_history IS NULL OR NOT EXISTS(SELECT FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved')
 THEN RAISE insufficient_privilege; END IF;
 IF p_before IS NOT NULL THEN
   SELECT attempted_at INTO cutoff FROM public.assistant_campaign_attempts WHERE club_id=p_club AND attempt_id=p_before;
   IF NOT FOUND THEN RAISE invalid_parameter_value; END IF;
 END IF;
 RETURN (WITH page AS (
   SELECT a.attempt_id,a.post_id,a.channel,a.target,a.attempted_at,a.followup_at,
     coalesce(a.followup_at,a.attempted_at)+interval '5 minutes'<=statement_timestamp() AS ready,
     s.external_message_id AS receipt,s.status AS reported,s.sent_at,
     f.outcome,f.actor,f.evidence_ref,f.checked_at
   FROM public.assistant_campaign_attempts a
   LEFT JOIN public.post_channel_status s ON s.post_id=a.post_id AND s.channel::text=a.channel AND s.club_id=a.club_id
   LEFT JOIN public.assistant_campaign_findings f ON f.attempt_id=a.attempt_id
   WHERE a.club_id=p_club AND (p_before IS NULL OR (a.attempted_at,a.attempt_id)<(cutoff,p_before))
   AND (f.attempt_id IS NOT NULL)=p_history
   AND (p_history OR s.status IS DISTINCT FROM 'sent' OR s.sent_at IS NULL OR nullif(btrim(s.external_message_id),'') IS NULL)
   ORDER BY a.attempted_at DESC,a.attempt_id DESC LIMIT 11
 ), visible AS (SELECT * FROM page ORDER BY attempted_at DESC,attempt_id DESC LIMIT 10)
 SELECT jsonb_build_object('club',p_club,'history',p_history,'more',(SELECT count(*) FROM page)>10,
 'items',coalesce(jsonb_agg(to_jsonb(visible) ORDER BY attempted_at DESC,attempt_id DESC),'[]'::jsonb)) FROM visible);
END $$;

CREATE FUNCTION public.assistant_campaign_review_delivery(p_club uuid,p_attempt uuid,p_outcome text,p_evidence text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a public.assistant_campaign_attempts; prior public.assistant_campaign_findings;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT * INTO a FROM public.assistant_campaign_attempts WHERE attempt_id=p_attempt AND club_id=p_club FOR UPDATE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT * INTO prior FROM public.assistant_campaign_findings WHERE attempt_id=p_attempt;
 IF FOUND THEN RETURN prior.actor=auth.uid() AND prior.outcome IS NOT DISTINCT FROM p_outcome
 AND prior.evidence_ref IS NOT DISTINCT FROM p_evidence; END IF;
 IF coalesce(a.followup_at,a.attempted_at)+interval '5 minutes'>clock_timestamp()
 OR EXISTS(SELECT FROM public.post_channel_status s WHERE s.post_id=a.post_id AND s.channel::text=a.channel
 AND s.club_id=p_club AND s.status='sent' AND s.sent_at IS NOT NULL AND nullif(btrim(s.external_message_id),'') IS NOT NULL)
 THEN RETURN false; END IF;
 INSERT INTO public.assistant_campaign_findings(attempt_id,actor,outcome,evidence_ref)
 VALUES(p_attempt,auth.uid(),p_outcome,p_evidence);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.assistant_campaign_delivery_list(uuid,boolean,uuid),
 public.assistant_campaign_review_delivery(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_campaign_delivery_list(uuid,boolean,uuid),
 public.assistant_campaign_review_delivery(uuid,uuid,text,text) TO authenticated;

-- Do not start a delayed overflow message after the review window opens.
CREATE FUNCTION public.assistant_campaign_followup_deadline() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF OLD.attempted_at+interval '5 minutes'<=clock_timestamp() THEN RETURN NULL; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_campaign_followup_deadline() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_campaign_followup_deadline BEFORE UPDATE OF followup_at ON public.assistant_campaign_attempts
 FOR EACH ROW EXECUTE FUNCTION public.assistant_campaign_followup_deadline();
COMMIT;
