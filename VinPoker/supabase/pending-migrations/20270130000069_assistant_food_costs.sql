-- Additional evidence for new owner snapshots only. Keep the V2 vector and ledger unchanged.
BEGIN;
CREATE FUNCTION public.assistant_capture_food_costs() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE lo timestamptz; hi timestamptz; evidence jsonb;
BEGIN
 NEW.report:=NEW.report-'foodCosts';
 IF jsonb_typeof(NEW.operating_sources->'food') IS DISTINCT FROM 'array' THEN RETURN NEW; END IF;
 lo:=(NEW.report->>'start')::timestamptz;
 hi:=(NEW.report->>'endExclusive')::timestamptz;
 WITH orders AS (
   SELECT o.*,o.paid_at>=lo AND o.paid_at<hi AS sale,
     (o.status='cancelled' AND o.cancelled_at>=lo AND o.cancelled_at<hi) IS TRUE AS cancel
   FROM public.fnb_orders o WHERE o.club_id=NEW.club_id AND o.paid_at IS NOT NULL
     AND ((o.paid_at>=lo AND o.paid_at<hi) OR (o.status='cancelled' AND o.cancelled_at>=lo AND o.cancelled_at<hi))
 ), checked AS MATERIALIZED (
   SELECT o.id,o.is_comp AS comp,o.sale,o.cancel,l.lines,
     CASE WHEN l.valid AND l.total=o.cogs_vnd AND o.cogs_vnd>=0 AND (NOT o.is_comp OR o.subtotal_vnd=0)
       AND (NOT o.cancel OR (o.cancelled_at>=o.paid_at AND
         (SELECT count(*)=1 AND bool_and(e.club_id=o.club_id AND e.new_status='cancelled')
          FROM public.fnb_order_events e WHERE e.order_id=o.id AND e.action='cancelled')))
       THEN o.cogs_vnd END AS cost,
     CASE WHEN o.cancel THEN floor_private.fnb_cancel_cogs_reversal_v1(o.id,o.cogs_vnd,o.shipped_at) ELSE 0 END AS reversal
   FROM orders o CROSS JOIN LATERAL (
     SELECT count(*)>0 AND count(*)=(SELECT count(*) FROM public.fnb_order_items i WHERE i.order_id=o.id)
       AND bool_and((s.club_id=o.club_id AND i.club_id=o.club_id AND i.order_id=o.id
         AND s.qty=i.qty AND s.unit_cost=i.unit_cost_snapshot) IS TRUE) AS valid,
       round(sum(s.qty*s.unit_cost)) AS total,
       jsonb_agg(s.line_id ORDER BY s.line_id) FILTER(WHERE s.club_id=o.club_id AND i.club_id=o.club_id AND i.order_id=o.id) AS lines
     FROM floor_private.fnb_paid_line_snapshot_v1 s LEFT JOIN public.fnb_order_items i ON i.id=s.line_id
     WHERE s.order_id=o.id
   ) l
 ), entries AS (
   SELECT id,comp,sale,cancel,cost,CASE WHEN cost IS NOT NULL THEN reversal END AS returned,
     coalesce(lines,'[]'::jsonb) AS lines FROM checked
 )
 SELECT jsonb_build_object('artifact',NEW.operating_sources->'artifact',
   'rows',coalesce(jsonb_agg(to_jsonb(e) ORDER BY id),'[]'::jsonb),
   'net',CASE WHEN count(*)=count(cost) THEN coalesce(sum((CASE WHEN sale THEN cost ELSE 0 END)-returned) FILTER(WHERE NOT comp),0) END,
   'compNet',CASE WHEN count(*)=count(cost) THEN coalesce(sum((CASE WHEN sale THEN cost ELSE 0 END)-returned) FILTER(WHERE comp),0) END)
 INTO evidence FROM entries e;
 NEW.report:=NEW.report||jsonb_build_object('foodCosts',evidence);
 RETURN NEW;
EXCEPTION
 WHEN data_exception THEN RETURN NEW;
 WHEN raise_exception THEN
   IF SQLERRM<>'fnb_cancel_cost_receipt_invalid' THEN RAISE; END IF;
   RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_capture_food_costs() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_owner_food_costs BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_capture_food_costs();
COMMIT;
