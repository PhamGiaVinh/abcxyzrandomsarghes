-- Aggregate only the claimed revision. Never include receipt keys in the transport.
BEGIN;
ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_reminders;
REVOKE ALL ON FUNCTION public.assistant_claim_before_reminders(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; evidence jsonb; totals jsonb;
BEGIN
 job:=public.assistant_claim_before_reminders(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report->'reminderDelivery' INTO STRICT evidence FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF jsonb_typeof(evidence) IS DISTINCT FROM 'array' THEN RETURN job; END IF;
 SELECT jsonb_build_object(
   'accepted',count(*) FILTER(WHERE r->>'state'='accepted'),
   'suppressed',count(*) FILTER(WHERE r->>'state'='suppressed'),
   'unknown',count(*) FILTER(WHERE r->>'state'='unknown'),
   'pending',count(*) FILTER(WHERE r->>'state'='pending'))
 INTO totals FROM jsonb_array_elements(evidence) r
 HAVING count(*)=count(DISTINCT r->>'id')
 AND count(*)=count(*) FILTER(WHERE r->>'state' IN ('accepted','suppressed','unknown','pending'));
 IF totals IS NULL THEN RETURN job; END IF;
 RETURN job||jsonb_build_object('reminderDelivery',totals);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
