-- After 136, 138, 20270130000007 and 008. Only new standalone intakes
-- participate. Earlier rows have no observation, even on a corrected day.
BEGIN;
ALTER TABLE public.assistant_request_intake ADD COLUMN usage_observed boolean;
ALTER TABLE public.assistant_request_intake ALTER COLUMN usage_observed SET DEFAULT true;

CREATE FUNCTION public.assistant_snapshot_intake_usage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE evidence jsonb;
BEGIN
 NEW.report:=NEW.report-'intakeUsage';
 IF jsonb_typeof(NEW.report->'standaloneCases') IS DISTINCT FROM 'object' THEN RETURN NEW; END IF;
 -- Match the selector request ID (117). Use the original event even if
 -- reservation and enqueue straddle 06:00. Never divide the club spend by case count.
 WITH observed AS (
  SELECT i.case_id,i.event_key,substring(sha256(convert_to(
   '["concierge","'||NEW.club_id::text||'","'||i.event_key||'"]','UTF8')) FROM 1 FOR 16) AS digest
  FROM jsonb_each(NEW.report->'standaloneCases') k
  JOIN public.assistant_request_intake i ON i.case_id=k.key::uuid AND i.event_key=k.value->>'source'
  JOIN public.assistant_replies r ON r.event_key=i.event_key AND r.club_id=NEW.club_id
  WHERE i.usage_observed AND i.event_key ~ '^[0-9]+:[0-9]+$'
 ), mapped AS (
  SELECT case_id,event_key,encode(set_byte(set_byte(digest,6,(get_byte(digest,6)&15)|128),
    8,(get_byte(digest,8)&63)|128),'hex')::uuid AS request_id FROM observed
 )
 SELECT jsonb_object_agg(m.case_id,jsonb_build_object(
  'source',m.event_key,'request',m.request_id,'day',c.business_day,
  'state',CASE WHEN c.request_id IS NULL THEN 'no_hold'
    WHEN c.actual IS NULL THEN 'pending'
    WHEN c.prompt_tokens+c.completion_tokens=0 THEN 'stopped'
    WHEN c.prompt_tokens+c.completion_tokens>0 THEN 'used' ELSE 'unknown' END,
  'micros',CASE WHEN c.request_id IS NULL THEN '0' ELSE c.actual::text END
 )) INTO evidence FROM mapped m LEFT JOIN public.assistant_model_calls c USING(request_id)
 WHERE c.request_id IS NULL OR (c.club_id=NEW.club_id AND c.dept='concierge');
 IF evidence IS NOT NULL THEN
  NEW.report:=NEW.report||jsonb_build_object('intakeUsage',evidence);
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_intake_usage() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_webhook_intake_usage BEFORE INSERT ON public.assistant_owner_support_days
 FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_intake_usage();

ALTER FUNCTION public.assistant_queue_counts(jsonb) RENAME TO assistant_queue_before_usage;
CREATE FUNCTION public.assistant_queue_counts(r jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE q jsonb:=public.assistant_queue_before_usage(r);
 total bigint:=(q->>'intakeTotal')::bigint; u jsonb:=r->'intakeUsage'; summary jsonb;
BEGIN
 IF total IS NULL OR total=0 OR jsonb_typeof(u) IS DISTINCT FROM 'object' THEN RETURN q; END IF;
 WITH items AS (
  SELECT k.key AS id,k.value->>'request' AS request,k.value->>'source' AS source,
    k.value->>'state' AS state,k.value->'micros' AS amount,
    r->'standaloneCases'->k.key->>'outcome'='verified' AS verified
  FROM jsonb_each(u) k
 ), evidence AS (
  SELECT *,CASE WHEN jsonb_typeof(amount)='string' AND (amount#>>'{}') ~ '^(0|[1-9][0-9]{0,15})$'
    THEN (amount#>>'{}')::numeric END AS micros FROM items
 )
 SELECT jsonb_build_object('cases',total,'verified',(q->>'intakeVerified')::bigint,
   'without',count(*) FILTER(WHERE state IN ('no_hold','stopped')),
   'pending',count(*) FILTER(WHERE state='pending'),
   'verifiedPending',count(*) FILTER(WHERE state='pending' AND verified),
   'micros',CASE WHEN count(micros)=total THEN sum(micros)::text END,
   'verifiedMicros',CASE WHEN count(*) FILTER(WHERE verified AND micros IS NULL)=0
      THEN sum(micros) FILTER(WHERE verified)::text END)
 INTO summary FROM evidence
 HAVING count(*)=total AND count(DISTINCT request)=total AND count(*) FILTER(WHERE
   source=r->'standaloneCases'->id->>'source'
   AND request ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
   AND ((state='pending' AND amount='null'::jsonb)
     OR (state IN ('stopped','no_hold') AND micros=0)
     OR (state='used' AND micros BETWEEN 0 AND 9007199254740991)))=total;
 IF summary IS NULL THEN RETURN q; END IF;
 RETURN q||jsonb_build_object('intakeUsage',summary);
END $$;
REVOKE ALL ON FUNCTION public.assistant_queue_counts(jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
