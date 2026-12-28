-- Disable authenticated RPCs and restore the migration 93 trigger body to roll back.
-- Retain owner attestations and frozen cohort evidence. No payment effect.
BEGIN;
CREATE TABLE public.assistant_service_usage(
 order_id uuid PRIMARY KEY, journey uuid NOT NULL REFERENCES public.assistant_journeys(id),
 club_id uuid NOT NULL REFERENCES public.clubs(id), kind text NOT NULL CHECK(kind IN ('room','ride')),
 slot uuid NOT NULL REFERENCES public.assistant_inventory(id), used_at timestamptz NOT NULL CHECK(isfinite(used_at)),
 receipt text NOT NULL CHECK(receipt ~ '^[A-Z0-9][A-Z0-9._/-]{2,79}$'),
 verified_by uuid NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(club_id,kind,receipt)
);
ALTER TABLE public.assistant_service_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_service_usage FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX assistant_usage_day ON public.assistant_service_usage(club_id,used_at);
CREATE FUNCTION public.assistant_usage_orders(p_club uuid,p_slot uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE i public.assistant_inventory;
BEGIN
 SELECT s.* INTO i FROM public.assistant_inventory s JOIN public.clubs c ON c.id=s.club_id
 WHERE s.id=p_slot AND c.id=p_club AND c.owner_id=auth.uid() AND c.status='approved';
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('order',o->>'id','club',p_club,'slot',p_slot,
   'kind',i.kind,'start',i.starts_at,'used',u.used_at,'receipt',u.receipt) ORDER BY o->>'id'),'[]')
 FROM public.assistant_journeys j JOIN public.assistant_links l ON l.id=j.binding AND l.club_id=p_club
 CROSS JOIN LATERAL jsonb_array_elements(j.result->'orders') o
 LEFT JOIN public.assistant_service_cancellations x ON x.order_id=(o->>'id')::uuid
 LEFT JOIN public.assistant_service_usage u ON u.order_id=(o->>'id')::uuid AND u.club_id=p_club AND u.journey=j.id
 WHERE j.slots @> ARRAY[p_slot] AND o->>'status'='CONFIRMED' AND o->>'kind'=i.kind
 AND o->>'resource'=i.resource::text AND o#>>'{slots,0,id}'=p_slot::text
 AND (o#>>'{slots,0,start}')::numeric=extract(epoch FROM i.starts_at)
 AND (x.state IS NULL OR x.state='DECLINED'));
END $$;

CREATE FUNCTION public.assistant_verify_usage(p_club uuid,p_slot uuid,p_order uuid,p_used timestamptz,p_receipt text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE jid uuid; item jsonb; actor uuid:=auth.uid(); evidence text:=upper(btrim(p_receipt));
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=actor AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT j.id INTO STRICT jid FROM public.assistant_journeys j JOIN public.assistant_links l ON l.id=j.binding
 WHERE l.club_id=p_club AND j.slots @> ARRAY[p_slot]
 AND j.result->'orders' @> jsonb_build_array(jsonb_build_object('id',p_order)) FOR UPDATE OF j;
 SELECT v INTO STRICT item FROM jsonb_array_elements(public.assistant_usage_orders(p_club,p_slot)) v
 WHERE v->>'order'=p_order::text;
 IF p_used IS NULL OR NOT isfinite(p_used) OR p_used>clock_timestamp() OR p_used<(item->>'start')::timestamptz
 OR evidence IS NULL OR evidence !~ '^[A-Z0-9][A-Z0-9._/-]{2,79}$' THEN RAISE invalid_parameter_value; END IF;
 INSERT INTO public.assistant_service_usage(order_id,journey,club_id,kind,slot,used_at,receipt,verified_by)
 VALUES(p_order,jid,p_club,item->>'kind',p_slot,p_used,evidence,actor) ON CONFLICT DO NOTHING;
 IF NOT EXISTS(SELECT FROM public.assistant_service_usage WHERE order_id=p_order AND club_id=p_club
 AND journey=jid AND slot=p_slot AND used_at=p_used AND receipt=evidence AND verified_by=actor)
 THEN RAISE EXCEPTION 'usage receipt conflict' USING ERRCODE='23505'; END IF;
 RETURN item||jsonb_build_object('used',p_used,'receipt',evidence);
END $$;
REVOKE ALL ON FUNCTION public.assistant_usage_orders(uuid,uuid),public.assistant_verify_usage(uuid,uuid,uuid,timestamptz,text)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_usage_orders(uuid,uuid),public.assistant_verify_usage(uuid,uuid,uuid,timestamptz,text)
 TO authenticated;
CREATE OR REPLACE FUNCTION public.assistant_snapshot_returns() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz;
 zone_name text:=NEW.report->>'timezone'; summary jsonb;
BEGIN
 -- Only cohorts reaching each maturity date today. No booking or chat proxies.
 WITH visits AS (
 SELECT e.player_id AS actor,e.checked_in_at AS at_time,'entry:'||e.id AS ref
 FROM public.tournament_entries e JOIN public.tournaments t ON t.id=e.tournament_id
 WHERE t.club_id=NEW.club_id AND e.checked_in_at<hi AND e.player_id IS NOT NULL
 UNION ALL
 SELECT l.actor,o.shipped_at,'food:'||o.id
 FROM public.assistant_fnb_quotes q
 JOIN public.assistant_links l ON l.id=q.binding AND l.club_id=NEW.club_id
 JOIN public.tournament_registrations r ON r.id=q.registration_id AND r.club_id=l.club_id AND r.player_id=l.actor
 JOIN public.fnb_orders o ON o.id=q.order_id AND o.club_id=l.club_id AND o.client_request_id='assistant:'||q.id::text
 WHERE q.confirmed_at<=o.shipped_at AND o.paid_at<=o.shipped_at AND o.shipped_at<hi
 AND (o.cancelled_at IS NULL OR o.cancelled_at>=hi)
 UNION ALL
 SELECT l.actor,u.used_at,u.kind||':'||u.order_id
 FROM public.assistant_service_usage u JOIN public.assistant_journeys j ON j.id=u.journey
 JOIN public.assistant_links l ON l.id=j.binding AND l.club_id=u.club_id
 WHERE u.club_id=NEW.club_id AND u.used_at<hi
 ), days AS (
 SELECT actor,((at_time AT TIME ZONE zone_name)-interval '6 hours')::date AS d,ref,at_time FROM visits
 ), ranked AS (
 SELECT *,min(d) OVER(PARTITION BY actor) AS first_day FROM days
 ), people AS (
 SELECT NEW.business_day-first_day AS horizon,actor,
 (array_agg(ref ORDER BY at_time,ref))[1] AS first_ref,
 (array_agg(ref ORDER BY at_time,ref) FILTER(WHERE d>first_day))[1] AS repeat_ref
 FROM ranked WHERE NEW.business_day-first_day IN (7,30,90) GROUP BY actor,first_day
 ), cohorts AS (
 SELECT horizon,jsonb_agg(jsonb_build_object('first',first_ref,'repeat',repeat_ref) ORDER BY first_ref) AS refs
 FROM people GROUP BY horizon
 )
 SELECT '{"7":[],"30":[],"90":[]}'::jsonb||coalesce(jsonb_object_agg(horizon,refs),'{}'::jsonb)
 INTO summary FROM cohorts;
 NEW.report:=NEW.report||jsonb_build_object('returns',summary,'returnScope','services');
 RETURN NEW;
END $$;
COMMIT;
