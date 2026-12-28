-- Roll back by disabling cancellation intake and decisions. Preserve decision
-- history and original receipts. Reconcile released inventory before rollback.
BEGIN;
CREATE TABLE public.assistant_service_cancellations(
 order_id uuid PRIMARY KEY, journey uuid NOT NULL REFERENCES public.assistant_journeys(id),
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 state text NOT NULL DEFAULT 'REQUESTED' CHECK(state IN ('REQUESTED','CANCELLED','DECLINED')),
 decided_at timestamptz, decided_by uuid, clearance_ref text,
 CHECK ((state='REQUESTED')=(decided_at IS NULL) AND (state='REQUESTED')=(decided_by IS NULL)),
 CHECK ((state='CANCELLED')=(clearance_ref IS NOT NULL))
);
CREATE INDEX assistant_cancellation_journey ON public.assistant_service_cancellations(journey);
ALTER TABLE public.assistant_service_cancellations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_service_cancellations FROM PUBLIC,anon,authenticated,service_role;

-- Preview and submit use the same immutable order. Only a confirmed callback
-- submits. Never infer financial clearance from price or lack of payment data.
CREATE FUNCTION public.assistant_service_cancel_request(p_club uuid,p_bot bigint,p_chat bigint,
 p_order uuid,p_sent bigint,p_submit boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE jid uuid; item jsonb; current_state text; first_start numeric;
BEGIN
 IF p_sent IS NULL OR p_sent NOT BETWEEN extract(epoch FROM statement_timestamp())-300 AND extract(epoch FROM statement_timestamp())+5
 OR p_submit IS NULL THEN RETURN NULL; END IF;
 SELECT j.id,o.value INTO jid,item FROM public.assistant_journeys j
 JOIN public.assistant_links l ON l.id=j.binding JOIN public.clubs c ON c.id=l.club_id
 CROSS JOIN LATERAL jsonb_array_elements(j.result->'orders') o
 WHERE c.id=p_club AND c.status='approved' AND l.bot=p_bot AND l.chat=p_chat
 AND l.confirmed_at<=to_timestamp(p_sent) AND l.revoked_at IS NULL
 AND o.value->>'id'=p_order::text AND o.value->>'kind' IN ('room','ride')
 AND o.value->>'status'='CONFIRMED' FOR SHARE OF l,c FOR UPDATE OF j;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT state INTO current_state FROM public.assistant_service_cancellations WHERE order_id=p_order AND journey=jid;
 SELECT min((s->>'start')::numeric) INTO first_start FROM jsonb_array_elements(item->'slots') s;
 IF current_state IS NULL THEN
   IF first_start IS NULL OR first_start<=extract(epoch FROM clock_timestamp()) THEN RETURN NULL; END IF;
   IF p_submit THEN
     INSERT INTO public.assistant_service_cancellations(order_id,journey) VALUES(p_order,jid);
     current_state:='REQUESTED';
   END IF;
 END IF;
 RETURN jsonb_build_object('id',p_order,'journey',jid,'kind',item->>'kind','label',item->>'label',
 'start',first_start,'units',jsonb_array_length(item->'slots'),'price',item->'price','state',coalesce(current_state,'PREVIEW'));
END $$;

CREATE FUNCTION public.assistant_service_cancel_queue(p_club uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT EXISTS(SELECT FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved')
 THEN RAISE insufficient_privilege; END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.order_id,'journey',r.journey,
 'club',p_club,'requested',r.requested_at,'kind',o->>'kind','label',o->>'label',
 'price',o->'price','units',jsonb_array_length(o->'slots'),'start',o#>'{slots,0,start}')
 ORDER BY r.requested_at,r.order_id),'[]'::jsonb)
 FROM public.assistant_service_cancellations r JOIN public.assistant_journeys j ON j.id=r.journey
 JOIN public.assistant_links l ON l.id=j.binding CROSS JOIN LATERAL jsonb_array_elements(j.result->'orders') o
 WHERE l.club_id=p_club AND r.state='REQUESTED' AND o->>'id'=r.order_id::text);
END $$;

CREATE FUNCTION public.assistant_service_cancel_decide(p_club uuid,p_order uuid,p_approve boolean,p_clearance_ref text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); r public.assistant_service_cancellations; item jsonb;
 slots uuid[]; n integer; withdrawn timestamptz;
BEGIN
 IF p_approve IS NULL OR (p_approve AND (p_clearance_ref IS NULL OR p_clearance_ref !~ '^[A-Za-z0-9][A-Za-z0-9._/-]{2,79}$'))
 OR (NOT p_approve AND p_clearance_ref IS NOT NULL) THEN RAISE invalid_parameter_value; END IF;
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=actor AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT o.value,l.revoked_at INTO item,withdrawn FROM public.assistant_service_cancellations x
 JOIN public.assistant_journeys j ON j.id=x.journey JOIN public.assistant_links l ON l.id=j.binding
 CROSS JOIN LATERAL jsonb_array_elements(j.result->'orders') o
 WHERE x.order_id=p_order AND l.club_id=p_club AND o.value->>'id'=p_order::text
 AND o.value->>'status'='CONFIRMED' AND o.value->>'kind' IN ('room','ride')
 FOR SHARE OF l FOR UPDATE OF j;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT * INTO STRICT r FROM public.assistant_service_cancellations WHERE order_id=p_order FOR UPDATE;
 IF r.state<>'REQUESTED' THEN
   IF r.decided_by=actor AND (r.state='CANCELLED')=p_approve AND r.clearance_ref IS NOT DISTINCT FROM p_clearance_ref
   THEN RETURN r.state; END IF;
   RAISE EXCEPTION 'decision already recorded' USING ERRCODE='40001';
 END IF;
 IF p_approve THEN
   IF withdrawn IS NOT NULL THEN RAISE insufficient_privilege; END IF;
   SELECT array_agg((s->>'id')::uuid ORDER BY s->>'id') INTO slots FROM jsonb_array_elements(item->'slots') s;
   IF cardinality(slots) IS NULL OR cardinality(slots)<1 THEN RAISE invalid_parameter_value; END IF;
   PERFORM id FROM public.assistant_inventory WHERE id=ANY(slots) ORDER BY id FOR UPDATE;
   UPDATE public.assistant_inventory i SET reserved=i.reserved-1
   WHERE i.id=ANY(slots) AND i.club_id=p_club AND i.resource=(item->>'resource')::uuid
   AND i.kind=item->>'kind' AND i.reserved>0 AND i.starts_at>clock_timestamp()
   AND EXISTS(SELECT FROM jsonb_array_elements(item->'slots') s WHERE (s->>'id')::uuid=i.id
     AND (s->>'start')::numeric=extract(epoch FROM i.starts_at));
   GET DIAGNOSTICS n=ROW_COUNT;
   IF n<>cardinality(slots) THEN RAISE EXCEPTION 'inventory requires review' USING ERRCODE='40001'; END IF;
   DELETE FROM public.assistant_arrivals WHERE ride=p_order AND journey=r.journey;
 END IF;
 UPDATE public.assistant_service_cancellations SET state=CASE WHEN p_approve THEN 'CANCELLED' ELSE 'DECLINED' END,
 decided_at=clock_timestamp(),decided_by=actor,clearance_ref=p_clearance_ref WHERE order_id=p_order RETURNING state INTO r.state;
 RETURN r.state;
END $$;
REVOKE ALL ON FUNCTION public.assistant_service_cancel_request(uuid,bigint,bigint,uuid,bigint,boolean),
 public.assistant_service_cancel_queue(uuid),public.assistant_service_cancel_decide(uuid,uuid,boolean,text)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_service_cancel_request(uuid,bigint,bigint,uuid,bigint,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.assistant_service_cancel_queue(uuid),
 public.assistant_service_cancel_decide(uuid,uuid,boolean,text) TO authenticated;

-- Preview holds the journey row until commit, as does cancellation.
CREATE FUNCTION public.assistant_check_arrival_ride() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT FROM public.assistant_service_cancellations WHERE order_id=NEW.ride AND state='CANCELLED')
 THEN RAISE invalid_parameter_value; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_check_arrival_ride() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_check_arrival_ride BEFORE INSERT ON public.assistant_arrivals
FOR EACH ROW EXECUTE FUNCTION public.assistant_check_arrival_ride();
COMMIT;
