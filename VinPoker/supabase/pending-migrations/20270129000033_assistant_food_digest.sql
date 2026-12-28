-- Rollback: disable the trigger, retain earlier snapshots. Counts are milestones, not revenue.
BEGIN;
CREATE INDEX assistant_food_day ON public.assistant_fnb_quotes(confirmed_at,binding)
 WHERE order_id IS NOT NULL;
CREATE FUNCTION public.assistant_snapshot_food() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE lo timestamptz:=(NEW.report->>'start')::timestamptz;
 hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz; summary jsonb;
BEGIN
 SELECT jsonb_build_object(
 'created',coalesce(jsonb_agg(o.id ORDER BY o.id),'[]'),
 'paid',coalesce(jsonb_agg(o.id ORDER BY o.id) FILTER(WHERE o.paid_at<hi),'[]'),
 'shipped',coalesce(jsonb_agg(o.id ORDER BY o.id) FILTER(WHERE o.shipped_at<hi),'[]'),
 'cancelled',coalesce(jsonb_agg(o.id ORDER BY o.id) FILTER(WHERE o.cancelled_at<hi),'[]'))
 INTO summary FROM public.assistant_fnb_quotes q
 JOIN public.assistant_links l ON l.id=q.binding AND l.club_id=NEW.club_id
 JOIN public.tournament_registrations r ON r.id=q.registration_id AND r.club_id=l.club_id AND r.player_id=l.actor
 JOIN public.fnb_orders o ON o.id=q.order_id AND o.club_id=l.club_id AND o.client_request_id='assistant:'||q.id::text
 WHERE q.confirmed_at>=lo AND q.confirmed_at<hi AND q.order_id IS NOT NULL;
 NEW.report:=NEW.report||jsonb_build_object('food',summary);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_food() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_food BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_food();

ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_with_bookings;
REVOKE ALL ON FUNCTION public.assistant_claim_with_bookings(uuid,bigint) FROM service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; summary jsonb;
BEGIN
 job:=public.assistant_claim_with_bookings(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report->'food' INTO STRICT summary FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF summary IS NULL THEN RETURN job; END IF;
 RETURN job||jsonb_build_object('foodCreated',jsonb_array_length(summary->'created'),
 'foodPaid',jsonb_array_length(summary->'paid'),'foodShipped',jsonb_array_length(summary->'shipped'),
 'foodCancelled',jsonb_array_length(summary->'cancelled'));
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
