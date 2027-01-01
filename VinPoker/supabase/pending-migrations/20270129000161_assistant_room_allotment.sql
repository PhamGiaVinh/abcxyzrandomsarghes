-- After 160. Rollback: drop the capture trigger and function and restore
-- assistant_owner_claim from 160 with CREATE OR REPLACE. Preserve snapshots.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_room_allotment() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE summary jsonb; lo timestamptz:=(NEW.report->>'start')::timestamptz;
 hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz;
BEGIN
 NEW.report:=NEW.report-'roomAllotment';
 IF lo IS NULL OR hi IS NULL OR hi<=lo THEN RETURN NEW; END IF;
 -- One unit per confirmed order per slot. Pending cancellation still holds stock.
 WITH supply AS MATERIALIZED (
   SELECT id,resource,starts_at,capacity,reserved FROM public.assistant_inventory
   WHERE club_id=NEW.club_id AND kind='room' AND starts_at>=lo AND starts_at<hi
 ), proofs AS (
   SELECT s.id, jsonb_agg(DISTINCT o->>'id' ORDER BY o->>'id') AS orders
   FROM supply s JOIN public.assistant_journeys j ON j.slots @> ARRAY[s.id]
   JOIN public.assistant_links l ON l.id=j.binding AND l.club_id=NEW.club_id
   CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(j.result->'orders')='array'
     THEN j.result->'orders' ELSE '[]'::jsonb END) o
   LEFT JOIN public.assistant_service_cancellations x ON x.order_id::text=o->>'id'
   WHERE (x.order_id IS NULL OR (x.journey=j.id AND x.state IN ('REQUESTED','DECLINED')))
     AND o->>'kind'='room' AND o->>'status'='CONFIRMED'
     AND o->>'id' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
     AND o->>'resource'=s.resource::text
     AND o->'slots' @> jsonb_build_array(jsonb_build_object('id',s.id,'start',extract(epoch FROM s.starts_at)))
     AND CASE WHEN pg_input_is_valid(j.result->>'checked_at','timestamptz')
       THEN (j.result->>'checked_at')::timestamptz<s.starts_at ELSE false END
   GROUP BY s.id
 ), detail AS (
   SELECT s.*,coalesce(p.orders,'[]'::jsonb) orders FROM supply s LEFT JOIN proofs p USING(id)
 )
 SELECT jsonb_build_object('capacity',coalesce(sum(capacity),0),'reserved',coalesce(sum(reserved),0),
   'matched',coalesce(bool_and(reserved=jsonb_array_length(orders)),true),
   'percent',CASE WHEN bool_and(reserved=jsonb_array_length(orders))
     THEN round(100.0*sum(reserved)/nullif(sum(capacity),0),1) END,
   'slots',coalesce(jsonb_agg(jsonb_build_object('id',id,'start',starts_at,
     'capacity',capacity,'reserved',reserved,'orders',orders) ORDER BY starts_at,id),'[]'::jsonb))
 INTO summary FROM detail;
 NEW.report:=NEW.report||jsonb_build_object('roomAllotment',summary);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_room_allotment() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_room_allotment BEFORE INSERT ON public.assistant_owner_support_days
 FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_room_allotment();

CREATE OR REPLACE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; nights jsonb; a jsonb;
BEGIN
 job:=public.assistant_claim_before_nights(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report->'roomNightsUsed',report->'roomAllotment' INTO STRICT nights,a FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF jsonb_typeof(nights)='array' THEN
   job:=job||jsonb_build_object('roomNightsUsed',jsonb_array_length(nights));
 END IF;
 IF jsonb_typeof(a)='object' THEN
   job:=job||jsonb_build_object('roomAllotment',jsonb_build_object('capacity',a->'capacity',
     'reserved',a->'reserved','matched',a->'matched','percent',a->'percent'));
 END IF;
 RETURN job;
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
