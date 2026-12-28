-- Rollback: drop assistant_capture_food_sales trigger and function, preserve snapshots.
-- Native fnb_get_report recognition dates, half-open local day. No cash refund assertion.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_food_sales() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE lo timestamptz:=(NEW.report->>'start')::timestamptz;
 hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz; summary jsonb;
BEGIN
 WITH orders AS (
   SELECT o.id,o.subtotal_vnd AS amount,o.paid_at>=lo AND o.paid_at<hi AS sale,
     coalesce(o.cancelled_at>=lo AND o.cancelled_at<hi,false) AS reversal,
     o.paid_by,o.cancelled_by,
     (r.id IS NOT NULL AND o.client_request_id='assistant:'||q.id::text
       AND q.confirmed_at<=o.paid_at AND o.payment_method='cash'
       AND q.terms->>'currency'='VND' AND q.terms->>'method'='cash' AND o.status IN ('paid','shipped','cancelled')
       AND q.terms->'total'=to_jsonb(o.subtotal_vnd) AND o.subtotal_vnd BETWEEN 0 AND 9007199254740991
       AND (o.status<>'cancelled' OR o.cancelled_at IS NOT NULL)
       AND (o.cancelled_at IS NULL OR (o.status='cancelled' AND o.cancelled_at>=o.paid_at))) AS matched
   FROM public.fnb_orders o
   LEFT JOIN public.assistant_fnb_quotes q ON q.order_id=o.id
   LEFT JOIN public.assistant_links l ON l.id=q.binding AND l.club_id=o.club_id
   LEFT JOIN public.tournament_registrations r ON r.id=q.registration_id AND r.club_id=o.club_id AND r.player_id=l.actor
   WHERE o.club_id=NEW.club_id AND NOT coalesce(o.is_comp,false)
     AND (q.id IS NOT NULL OR o.client_request_id LIKE 'assistant:%')
     AND o.paid_at IS NOT NULL AND ((o.paid_at>=lo AND o.paid_at<hi) OR (o.cancelled_at>=lo AND o.cancelled_at<hi))
 ), receipts AS (
   SELECT o.*,p.ids[1] AS payment,c.ids[1] AS cancellation,
    (o.matched AND cardinality(p.ids)=1 AND p.valid
      AND (NOT o.reversal OR (cardinality(c.ids)=1 AND c.valid))) IS TRUE AS verified
   FROM orders o
   CROSS JOIN LATERAL (
     SELECT array_agg(e.id) ids,bool_and(e.actor=o.paid_by AND e.old_status='pending' AND e.new_status='paid') valid
     FROM public.fnb_order_events e WHERE e.club_id=NEW.club_id AND e.order_id=o.id AND e.action='paid'
   ) p
   CROSS JOIN LATERAL (
     SELECT array_agg(e.id) ids,bool_and(e.actor=o.cancelled_by AND e.old_status IN ('paid','shipped') AND e.new_status='cancelled') valid
     FROM public.fnb_order_events e WHERE e.club_id=NEW.club_id AND e.order_id=o.id AND e.action='cancelled'
   ) c
 )
 SELECT jsonb_build_object(
   'sales',CASE WHEN count(*) FILTER(WHERE NOT verified)=0 THEN coalesce(sum(amount) FILTER(WHERE sale),0) END,
   'reversals',CASE WHEN count(*) FILTER(WHERE NOT verified)=0 THEN coalesce(sum(amount) FILTER(WHERE reversal),0) END,
   'review',coalesce(jsonb_agg(id ORDER BY id) FILTER(WHERE NOT verified),'[]'),
   'sources',coalesce(jsonb_agg(jsonb_build_object('order',id,'payment',payment,'sale',sale,
     'cancel',CASE WHEN reversal THEN cancellation END,'amount',amount) ORDER BY id) FILTER(WHERE verified),'[]')
 ) INTO summary FROM receipts;
 NEW.report:=NEW.report||jsonb_build_object('foodSales',summary);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_food_sales() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_food_sales BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_food_sales();
COMMIT;
