-- Count accepted replies separately from AI resolutions and business transactions.
BEGIN;
CREATE TABLE public.assistant_lookup_receipts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 club_id uuid NOT NULL REFERENCES public.clubs(id),
 binding uuid NOT NULL REFERENCES public.assistant_links(id),
 bot bigint NOT NULL CHECK(bot>0),
 update_id bigint NOT NULL CHECK(update_id BETWEEN 0 AND 9007199254740991),
 message_id bigint NOT NULL CHECK(message_id BETWEEN 1 AND 9007199254740991),
 kind text NOT NULL CHECK(kind IN ('ticket','food','journey')),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(bot,update_id)
);
CREATE INDEX assistant_lookup_window ON public.assistant_lookup_receipts(club_id,recorded_at);
ALTER TABLE public.assistant_lookup_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_lookup_receipts FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_lookup_accepted(p_club uuid,p_bot bigint,p_chat bigint,p_sent bigint,
 p_update bigint,p_message bigint,p_kind text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE link uuid;
BEGIN
 IF p_sent IS NULL OR p_sent NOT BETWEEN 1 AND 9999999999 OR
 to_timestamp(p_sent) NOT BETWEEN statement_timestamp()-interval '2 minutes' AND statement_timestamp()+interval '5 seconds'
 THEN RETURN false; END IF;
 SELECT l.id INTO link FROM public.assistant_links l JOIN public.clubs c ON c.id=l.club_id
 WHERE c.status='approved' AND l.club_id=p_club AND l.bot=p_bot AND l.chat=p_chat
 AND l.confirmed_at<=to_timestamp(p_sent) AND l.revoked_at IS NULL FOR SHARE OF l,c;
 IF link IS NULL THEN RETURN false; END IF;
 INSERT INTO public.assistant_lookup_receipts(club_id,binding,bot,update_id,message_id,kind)
 VALUES(p_club,link,p_bot,p_update,p_message,p_kind) ON CONFLICT(bot,update_id) DO NOTHING;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.assistant_lookup_accepted(uuid,bigint,bigint,bigint,bigint,bigint,text)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_lookup_accepted(uuid,bigint,bigint,bigint,bigint,bigint,text) TO service_role;

-- One representative receipt per linked VinPoker account, including after relink.
CREATE FUNCTION public.assistant_snapshot_lookups() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE evidence jsonb;
BEGIN
 NEW.report:=NEW.report-'privateLookups';
 WITH events AS (
  SELECT r.id,r.kind,row_number() OVER(PARTITION BY l.actor ORDER BY r.recorded_at,r.id) AS ordinal
  FROM public.assistant_lookup_receipts r JOIN public.assistant_links l ON l.id=r.binding
  AND l.club_id=r.club_id AND l.bot=r.bot
  WHERE r.club_id=NEW.club_id AND r.recorded_at>=(NEW.report->>'start')::timestamptz
   AND r.recorded_at<(NEW.report->>'endExclusive')::timestamptz
 )
 SELECT jsonb_build_object(
   'accounts',jsonb_agg(id ORDER BY id) FILTER(WHERE ordinal=1),
   'ticket',coalesce(jsonb_agg(id ORDER BY id) FILTER(WHERE kind='ticket'),'[]'),
   'food',coalesce(jsonb_agg(id ORDER BY id) FILTER(WHERE kind='food'),'[]'),
   'journey',coalesce(jsonb_agg(id ORDER BY id) FILTER(WHERE kind='journey'),'[]'))
 INTO evidence FROM events HAVING count(*)>0;
 -- No events cannot establish that collection was enabled.
 IF evidence IS NOT NULL THEN NEW.report:=NEW.report||jsonb_build_object('privateLookups',evidence); END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_lookups() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_lookups BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_lookups();

ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_lookups;
REVOKE ALL ON FUNCTION public.assistant_claim_before_lookups(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; evidence jsonb;
BEGIN
 job:=public.assistant_claim_before_lookups(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report->'privateLookups' INTO STRICT evidence FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF evidence IS NULL THEN RETURN job; END IF;
 RETURN job||jsonb_build_object('privateLookups',jsonb_build_object(
  'accounts',jsonb_array_length(evidence->'accounts'),'ticket',jsonb_array_length(evidence->'ticket'),
  'food',jsonb_array_length(evidence->'food'),'journey',jsonb_array_length(evidence->'journey')));
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;