-- After 009. Only explicit, accepted, single-source parent messages.
BEGIN;
CREATE TABLE public.assistant_direct_turns (
 event_key text PRIMARY KEY REFERENCES public.assistant_replies(event_key),
 parent_key text NOT NULL REFERENCES public.assistant_replies(event_key),
 case_id uuid NOT NULL REFERENCES public.assistant_request_intake(case_id),
 CHECK(event_key<>parent_key)
);
CREATE INDEX assistant_turn_case ON public.assistant_direct_turns(case_id);
ALTER TABLE public.assistant_direct_turns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_direct_turns FROM PUBLIC,anon,authenticated,service_role;

-- Only a fresh outbox insertion can attach a turn. Never re-parent retries.
CREATE FUNCTION public.assistant_link_direct_turn() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE prior public.assistant_replies; root uuid;
 parent bigint:=current_setting('vinpoker.turn_parent',true)::bigint;
BEGIN
 IF NEW.needs_staff OR jsonb_array_length(NEW.sources)<>1 THEN RETURN NEW; END IF;
 BEGIN
  SELECT * INTO STRICT prior FROM public.assistant_replies r
  WHERE r.club_id=NEW.club_id AND r.chat_id=NEW.chat_id AND r.message_id=parent
    AND split_part(r.event_key,':',1)=split_part(NEW.event_key,':',1) AND r.state='accepted';
 EXCEPTION WHEN no_data_found OR too_many_rows THEN RETURN NEW;
 END;
 IF prior.finished_at IS NULL OR prior.finished_at>NEW.queued_at
 OR prior.finished_at<=NEW.queued_at-interval '30 minutes' OR prior.needs_staff
 OR prior.locale<>NEW.locale OR prior.sources<>NEW.sources THEN RETURN NEW; END IF;
 SELECT i.case_id INTO root FROM public.assistant_request_intake i
 WHERE i.event_key=prior.event_key AND i.usage_observed;
 IF root IS NULL THEN
  SELECT t.case_id INTO root FROM public.assistant_direct_turns t WHERE t.event_key=prior.event_key;
 END IF;
 IF root IS NOT NULL THEN
  INSERT INTO public.assistant_direct_turns VALUES(NEW.event_key,prior.event_key,root);
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_link_direct_turn() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_link_direct_turn AFTER INSERT ON public.assistant_replies
 FOR EACH ROW WHEN (NEW.event_key=current_setting('vinpoker.turn_event',true))
 EXECUTE FUNCTION public.assistant_link_direct_turn();

CREATE FUNCTION public.assistant_queue_reply(p_club uuid,p_key text,p_chat bigint,p_locale text,
 p_sources jsonb,p_staff boolean,p_parent_message bigint,p_inbound_message bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_parent_message IS NULL OR p_inbound_message IS NULL OR p_parent_message<1
 OR p_inbound_message<=p_parent_message OR p_inbound_message>9007199254740991
 THEN RAISE invalid_parameter_value; END IF;
 PERFORM set_config('vinpoker.turn_parent',p_parent_message::text,true);
 PERFORM set_config('vinpoker.turn_event',p_key,true);
 PERFORM public.assistant_queue_reply(p_club,p_key,p_chat,p_locale,p_sources,p_staff);
 PERFORM set_config('vinpoker.turn_event','',true);
 PERFORM set_config('vinpoker.turn_parent','',true);
END $$;
REVOKE ALL ON FUNCTION public.assistant_queue_reply(uuid,text,bigint,text,jsonb,boolean,bigint,bigint)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_queue_reply(uuid,text,bigint,text,jsonb,boolean,bigint,bigint) TO service_role;

-- Only turns in the opening cohort, before that operating day's cutoff.
CREATE FUNCTION public.assistant_snapshot_direct_turns() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE evidence jsonb;
BEGIN
 NEW.report:=NEW.report-'directTurns';
 IF NOT NEW.report ? 'intakeUsage' THEN RETURN NEW; END IF;
 WITH turns AS (
  SELECT t.*,substring(sha256(convert_to(
    '["concierge","'||NEW.club_id::text||'","'||t.event_key||'"]','UTF8')) FROM 1 FOR 16) AS digest
  FROM jsonb_object_keys(NEW.report->'intakeUsage') k(id)
  JOIN public.assistant_direct_turns t ON t.case_id=k.id::uuid
  JOIN public.assistant_replies r ON r.event_key=t.event_key AND r.club_id=NEW.club_id
  WHERE r.queued_at<(NEW.report->>'endExclusive')::timestamptz
 ), mapped AS (
  SELECT *,encode(set_byte(set_byte(digest,6,(get_byte(digest,6)&15)|128),
     8,(get_byte(digest,8)&63)|128),'hex')::uuid AS request_id FROM turns
 )
 SELECT jsonb_object_agg(m.event_key,jsonb_build_object('parent',m.parent_key,'case',m.case_id,
   'request',m.request_id,'day',c.business_day,
   'state',CASE WHEN c.request_id IS NULL THEN 'no_hold'
      WHEN c.actual IS NULL THEN 'pending' WHEN c.prompt_tokens+c.completion_tokens=0 THEN 'stopped'
      WHEN c.prompt_tokens+c.completion_tokens>0 THEN 'used' ELSE 'unknown' END,
   'micros',CASE WHEN c.request_id IS NULL THEN '0' ELSE c.actual::text END))
 INTO evidence FROM mapped m LEFT JOIN public.assistant_model_calls c
 ON c.request_id=m.request_id AND c.club_id=NEW.club_id AND c.dept='concierge';
 IF evidence IS NOT NULL THEN NEW.report:=NEW.report||jsonb_build_object('directTurns',evidence); END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_direct_turns() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_webhook_intake_usage_turns BEFORE INSERT ON public.assistant_owner_support_days
 FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_direct_turns();
-- Daily renderers consume counts and integer amounts only, never event IDs.
ALTER FUNCTION public.assistant_queue_counts(jsonb) RENAME TO assistant_queue_before_turns;
CREATE FUNCTION public.assistant_queue_counts(r jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE q jsonb:=public.assistant_queue_before_turns(r);
 t jsonb:=r->'directTurns'; summary jsonb;
BEGIN
 IF q->'intakeUsage' IS NULL OR jsonb_typeof(t) IS DISTINCT FROM 'object' THEN RETURN q; END IF;
 WITH rows AS (
   SELECT k.key AS event,k.value->>'case' AS id,k.value->>'parent' AS parent,
     k.value->>'request' AS request,k.value->>'state' AS state,k.value->'micros' AS amount
   FROM jsonb_each(t) k
 ), items AS (
   SELECT *,CASE WHEN jsonb_typeof(amount)='string' AND (amount#>>'{}') ~ '^(0|[1-9][0-9]{0,15})$'
     THEN (amount#>>'{}')::numeric END AS micros FROM rows
 )
 SELECT jsonb_build_object('turns',count(*),'threads',count(DISTINCT id),
  'pending',count(*) FILTER(WHERE state='pending'),
  'micros',CASE WHEN count(micros)=count(*) THEN sum(micros)::text END)
 INTO summary FROM items
 HAVING count(*)>0 AND count(*)=count(DISTINCT request) AND count(*) FILTER(WHERE
  r->'intakeUsage' ? id AND event<>parent AND split_part(event,':',1)=split_part(parent,':',1)
  AND (parent=r->'intakeUsage'->id->>'source' OR t->parent->>'case'=id)
  AND ((state='pending' AND amount='null'::jsonb)
    OR (state IN ('stopped','no_hold') AND micros=0)
    OR (state='used' AND micros BETWEEN 0 AND 9007199254740991)))=count(*);
 IF summary IS NULL THEN RETURN q; END IF;
 RETURN q||jsonb_build_object('directTurns',summary);
END $$;
REVOKE ALL ON FUNCTION public.assistant_queue_counts(jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
