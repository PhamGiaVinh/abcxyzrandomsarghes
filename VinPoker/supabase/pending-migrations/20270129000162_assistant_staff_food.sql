-- After 097 and 147. Rollback: revoke the customer RPC, remove the capture
-- trigger/function, retain attribution receipts and historical snapshots.
BEGIN;
CREATE TABLE public.assistant_staff_food(
 order_id uuid PRIMARY KEY REFERENCES public.fnb_orders(id),
 club_id uuid NOT NULL REFERENCES public.clubs(id),
 binding uuid NOT NULL REFERENCES public.assistant_links(id),
 ticket uuid NOT NULL REFERENCES public.assistant_support_cases(id),
 reply uuid NOT NULL REFERENCES public.assistant_staff_outbox(request_id),
 assignment bigint NOT NULL REFERENCES public.assistant_case_events(id),
 confirmed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.assistant_staff_food ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_staff_food FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX assistant_staff_food_club ON public.assistant_staff_food(club_id,ticket);

-- A player explicitly credits a specific staff order to the open handoff.
-- No transcript, staff identity, amounts or other customers' orders returned.
CREATE FUNCTION public.assistant_my_staff_food(p_club uuid,p_binding uuid,p_ticket uuid,p_order uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE l public.assistant_links; t public.assistant_support_cases; item record;
 result jsonb:='[]'; linked boolean;
BEGIN
 SELECT b.* INTO l FROM public.assistant_links b JOIN public.clubs c ON c.id=b.club_id
 WHERE b.id=p_binding AND b.club_id=p_club AND c.status='approved' AND b.actor=auth.uid()
 AND b.confirmed_at IS NOT NULL AND b.revoked_at IS NULL FOR SHARE OF b,c;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT * INTO t FROM public.assistant_support_cases
 WHERE id=p_ticket AND club_id=p_club AND bot_id=l.bot AND chat_id=l.chat
 AND opened_at>=l.confirmed_at AND state='assigned' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 FOR item IN
   SELECT o.id,o.created_at,a.id assignment,r.request_id
   FROM public.fnb_orders o
   CROSS JOIN LATERAL (
     SELECT * FROM public.assistant_case_events e WHERE e.case_id=t.id AND e.happened_at<=o.created_at
     ORDER BY e.id DESC LIMIT 1
   ) a
   CROSS JOIN LATERAL (
     SELECT request_id FROM public.assistant_staff_outbox m
     WHERE m.case_id=t.id AND m.actor=a.actor AND m.state='accepted'
       AND m.queued_at>=a.happened_at AND m.finished_at BETWEEN m.queued_at AND o.created_at
     ORDER BY m.finished_at DESC,m.request_id LIMIT 1
   ) r
   WHERE o.club_id=p_club AND o.player_ref=l.actor AND o.created_by<>l.actor
     AND a.action='take' AND a.actor=o.created_by AND a.happened_at>=t.opened_at
     AND o.created_at BETWEEN t.opened_at AND statement_timestamp()
     AND NOT o.is_comp AND o.payment_method='cash' AND o.status IN ('pending','paid','shipped')
     AND o.client_request_id NOT LIKE 'assistant:%'
     AND NOT EXISTS(SELECT FROM public.assistant_fnb_quotes q WHERE q.order_id=o.id)
     AND (p_order IS NULL OR o.id=p_order)
   ORDER BY o.created_at DESC,o.id LIMIT 30 FOR SHARE OF o
 LOOP
   IF p_order IS NOT NULL THEN
     INSERT INTO public.assistant_staff_food(order_id,club_id,binding,ticket,reply,assignment)
     VALUES(item.id,p_club,l.id,t.id,item.request_id,item.assignment) ON CONFLICT DO NOTHING;
   END IF;
   SELECT EXISTS(SELECT FROM public.assistant_staff_food WHERE order_id=item.id AND club_id=p_club
     AND binding=l.id AND ticket=t.id) INTO linked;
   result:=result||jsonb_build_array(jsonb_build_object('order',item.id,'created',item.created_at,'linked',linked));
 END LOOP;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.assistant_my_staff_food(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_my_staff_food(uuid,uuid,uuid,uuid) TO authenticated;

CREATE FUNCTION public.assistant_snapshot_staff_food() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE lo timestamptz:=(NEW.report->>'start')::timestamptz;
 hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz; summary jsonb;
BEGIN
 NEW.report:=NEW.report-'assistedFoodSales';
 IF lo IS NULL OR hi IS NULL OR hi<=lo THEN RETURN NEW; END IF;
 WITH receipts AS (
   SELECT o.id,f.ticket,f.reply,o.subtotal_vnd amount,o.paid_at>=lo AND o.paid_at<hi sale,
     coalesce(o.cancelled_at>=lo AND o.cancelled_at<hi,false) reversal,
     p.ids[1] payment,c.ids[1] cancellation,
     (o.created_by=a.actor AND o.player_ref=l.actor AND a.case_id=t.id AND a.action='take'
       AND l.bot=t.bot_id AND l.chat=t.chat_id AND l.confirmed_at<=t.opened_at
       AND (l.revoked_at IS NULL OR l.revoked_at>=f.confirmed_at)
       AND r.case_id=t.id AND r.actor=a.actor AND r.state='accepted' AND r.queued_at>=a.happened_at
       AND r.finished_at BETWEEN r.queued_at AND o.created_at AND o.created_at<=f.confirmed_at
       AND o.created_at<=o.paid_at AND o.payment_method='cash' AND o.is_comp=false
       AND o.subtotal_vnd BETWEEN 0 AND 9007199254740991 AND o.status IN ('paid','shipped','cancelled')
       AND ((o.status='cancelled' AND o.cancelled_at>=o.paid_at)
         OR (o.status<>'cancelled' AND o.cancelled_at IS NULL))
       AND cardinality(p.ids)=1 AND p.valid
       AND (NOT coalesce(o.cancelled_at>=lo AND o.cancelled_at<hi,false)
         OR (cardinality(c.ids)=1 AND c.valid))) IS TRUE verified
   FROM public.assistant_staff_food f
   JOIN public.fnb_orders o ON o.id=f.order_id AND o.club_id=f.club_id
   JOIN public.assistant_links l ON l.id=f.binding AND l.club_id=f.club_id
   JOIN public.assistant_support_cases t ON t.id=f.ticket AND t.club_id=f.club_id
   JOIN public.assistant_staff_outbox r ON r.request_id=f.reply
   JOIN public.assistant_case_events a ON a.id=f.assignment
   CROSS JOIN LATERAL (
     SELECT array_agg(e.id) ids,bool_and(e.actor=o.paid_by AND e.old_status='pending' AND e.new_status='paid') valid
     FROM public.fnb_order_events e WHERE e.club_id=f.club_id AND e.order_id=o.id AND e.action='paid'
   ) p
   CROSS JOIN LATERAL (
     SELECT array_agg(e.id) ids,bool_and(e.actor=o.cancelled_by AND e.old_status IN ('paid','shipped') AND e.new_status='cancelled') valid
     FROM public.fnb_order_events e WHERE e.club_id=f.club_id AND e.order_id=o.id AND e.action='cancelled'
   ) c
   WHERE f.club_id=NEW.club_id AND o.client_request_id NOT LIKE 'assistant:%'
     AND NOT EXISTS(SELECT FROM public.assistant_fnb_quotes q WHERE q.order_id=o.id)
     AND o.paid_at IS NOT NULL AND ((o.paid_at>=lo AND o.paid_at<hi) OR (o.cancelled_at>=lo AND o.cancelled_at<hi))
 )
 SELECT jsonb_build_object(
   'sales',CASE WHEN count(*) FILTER(WHERE NOT verified)=0 THEN coalesce(sum(amount) FILTER(WHERE sale),0) END,
   'reversals',CASE WHEN count(*) FILTER(WHERE NOT verified)=0 THEN coalesce(sum(amount) FILTER(WHERE reversal),0) END,
   'review',coalesce(jsonb_agg(id ORDER BY id) FILTER(WHERE NOT verified),'[]'),
   'sources',coalesce(jsonb_agg(jsonb_build_object('order',id,'ticket',ticket,'reply',reply,
     'payment',payment,'sale',sale,'cancel',CASE WHEN reversal THEN cancellation END,'amount',amount)
     ORDER BY id) FILTER(WHERE verified),'[]')
 ) INTO summary FROM receipts;
 NEW.report:=NEW.report||jsonb_build_object('assistedFoodSales',summary);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_staff_food() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_staff_food BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_staff_food();
COMMIT;
