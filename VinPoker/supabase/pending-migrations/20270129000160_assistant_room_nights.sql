-- After 099 and 157. Roll back atomically: revoke authenticated EXECUTE
-- on both room RPCs, remove the capture trigger and its function, drop
-- assistant_owner_claim and rename assistant_claim_before_nights back to
-- assistant_owner_claim with service_role EXECUTE. Keep receipts and reports.
BEGIN;
CREATE TABLE public.assistant_room_nights(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 club_id uuid NOT NULL REFERENCES public.clubs(id),
 order_id uuid NOT NULL REFERENCES public.assistant_service_usage(order_id),
 slot uuid NOT NULL REFERENCES public.assistant_inventory(id),
 starts_at timestamptz NOT NULL CHECK(isfinite(starts_at)),
 receipt text NOT NULL CHECK(receipt ~ '^[A-Z0-9][A-Z0-9._/-]{2,79}$'),
 verified_by uuid NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(order_id,slot), UNIQUE(club_id,receipt)
);
CREATE INDEX assistant_room_night_window ON public.assistant_room_nights(club_id,starts_at);
ALTER TABLE public.assistant_room_nights ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_room_nights FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_room_night_orders(p_club uuid,p_slot uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE i public.assistant_inventory; zone_name text; cutoff timestamptz;
BEGIN
 SELECT s.* INTO i FROM public.assistant_inventory s JOIN public.clubs c ON c.id=s.club_id
 WHERE s.id=p_slot AND s.kind='room' AND c.id=p_club AND c.owner_id=auth.uid() AND c.status='approved';
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT timezone INTO STRICT zone_name FROM public.club_settings WHERE club_id=p_club
 AND timezone IN (SELECT name FROM pg_catalog.pg_timezone_names);
 cutoff:=((((i.starts_at AT TIME ZONE zone_name)-interval '6 hours')::date+1)+time '06:00') AT TIME ZONE zone_name;
 RETURN (
   SELECT coalesce(jsonb_agg(jsonb_build_object('club',p_club,'order',u.order_id,'slot',p_slot,
     'start',i.starts_at,'after',cutoff,'ready',statement_timestamp()>=cutoff,
     'proof',n.id,'receipt',n.receipt) ORDER BY u.order_id),'[]'::jsonb)
   FROM public.assistant_service_usage u
   JOIN public.assistant_journeys j ON j.id=u.journey AND j.slots @> ARRAY[p_slot,u.slot]
   JOIN public.assistant_links l ON l.id=j.binding AND l.club_id=u.club_id
   CROSS JOIN LATERAL jsonb_array_elements(j.result->'orders') o
   LEFT JOIN public.assistant_service_cancellations x ON x.order_id=u.order_id
   LEFT JOIN public.assistant_room_nights n ON n.order_id=u.order_id AND n.slot=i.id AND n.club_id=p_club
   WHERE u.club_id=p_club AND u.kind='room' AND u.used_at<cutoff
   AND (x.state IS NULL OR x.state='DECLINED')
   AND o->>'id'=u.order_id::text AND o->>'kind'='room' AND o->>'status'='CONFIRMED'
   AND o->>'resource'=i.resource::text AND o#>>'{slots,0,id}'=u.slot::text
   AND o->'slots' @> jsonb_build_array(jsonb_build_object('id',i.id,'start',extract(epoch FROM i.starts_at)))
 );
END $$;

CREATE FUNCTION public.assistant_verify_room_night(p_club uuid,p_slot uuid,p_order uuid,p_receipt text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); evidence text:=upper(btrim(p_receipt)); item jsonb; saved public.assistant_room_nights;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=actor AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 IF evidence IS NULL OR evidence !~ '^[A-Z0-9][A-Z0-9._/-]{2,79}$' THEN RAISE invalid_parameter_value; END IF;
 PERFORM j.id FROM public.assistant_service_usage u JOIN public.assistant_journeys j ON j.id=u.journey
 WHERE u.club_id=p_club AND u.order_id=p_order AND u.kind='room' AND p_slot=ANY(j.slots) FOR UPDATE OF j;
 IF NOT FOUND THEN RAISE no_data_found; END IF;
 SELECT v INTO STRICT item FROM jsonb_array_elements(public.assistant_room_night_orders(p_club,p_slot)) v
 WHERE v->>'order'=p_order::text AND v->>'ready'='true';
 INSERT INTO public.assistant_room_nights(club_id,order_id,slot,starts_at,receipt,verified_by)
 VALUES(p_club,p_order,p_slot,(item->>'start')::timestamptz,evidence,actor) ON CONFLICT DO NOTHING;
 SELECT * INTO saved FROM public.assistant_room_nights WHERE order_id=p_order AND slot=p_slot
 AND club_id=p_club AND receipt=evidence AND verified_by=actor;
 IF NOT FOUND THEN RAISE EXCEPTION 'night receipt conflict' USING ERRCODE='23505'; END IF;
 RETURN item||jsonb_build_object('proof',saved.id,'receipt',saved.receipt);
END $$;
REVOKE ALL ON FUNCTION public.assistant_room_night_orders(uuid,uuid),
 public.assistant_verify_room_night(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_room_night_orders(uuid,uuid),
 public.assistant_verify_room_night(uuid,uuid,uuid,text) TO authenticated;

-- Attribute a night to its booked start, never the day of late reconciliation.
CREATE FUNCTION public.assistant_snapshot_room_nights() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE rows_json jsonb; lo timestamptz:=(NEW.report->>'start')::timestamptz;
 hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz;
BEGIN
 NEW.report:=NEW.report-'roomNightsUsed';
 IF lo IS NULL OR hi IS NULL OR hi<=lo THEN RETURN NEW; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('proof',n.id,'order',n.order_id,
   'slot',n.slot,'start',n.starts_at) ORDER BY n.starts_at,n.id),'[]'::jsonb)
 INTO rows_json FROM public.assistant_room_nights n
 WHERE n.club_id=NEW.club_id AND n.starts_at>=lo AND n.starts_at<hi;
 NEW.report:=NEW.report||jsonb_build_object('roomNightsUsed',rows_json);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_room_nights() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_room_nights BEFORE INSERT ON public.assistant_owner_support_days
 FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_room_nights();

ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_nights;
REVOKE ALL ON FUNCTION public.assistant_claim_before_nights(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; nights jsonb;
BEGIN
 job:=public.assistant_claim_before_nights(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report->'roomNightsUsed' INTO STRICT nights FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF jsonb_typeof(nights)='array' THEN
   job:=job||jsonb_build_object('roomNightsUsed',jsonb_array_length(nights));
 END IF;
 RETURN job;
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
