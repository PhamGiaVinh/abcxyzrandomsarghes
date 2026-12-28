-- Rollback: revoke authenticated execute, restore the arrivals-only UI.
BEGIN;
CREATE INDEX assistant_ride_receipt_slots ON public.assistant_journeys USING gin(slots) WHERE result IS NOT NULL;
CREATE FUNCTION public.assistant_ride_manifest(p_club uuid,p_slot uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE i public.assistant_inventory; flights jsonb; rows_json jsonb; distinct_orders integer;
BEGIN
 SELECT s.* INTO i FROM public.assistant_inventory s JOIN public.clubs c ON c.id=s.club_id
 WHERE s.id=p_slot AND s.kind='ride' AND c.id=p_club AND c.owner_id=auth.uid() AND c.status='approved';
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 -- The booking survives unlink. Optional flight data follows active consent only.
 flights:=public.assistant_arrival_list(p_club,p_slot);
 SELECT coalesce(jsonb_agg(jsonb_build_object('ride',o->>'id','pending',coalesce(x.state='REQUESTED',false),
   'arrival',f) ORDER BY o->>'id'),'[]'::jsonb),count(DISTINCT o->>'id') INTO rows_json,distinct_orders
 FROM public.assistant_journeys j JOIN public.assistant_links l ON l.id=j.binding
 CROSS JOIN LATERAL jsonb_array_elements(j.result->'orders') o
 LEFT JOIN public.assistant_service_cancellations x ON x.journey=j.id AND x.order_id=(o->>'id')::uuid
 LEFT JOIN jsonb_array_elements(flights) f ON f->>'ride'=o->>'id'
 WHERE j.result IS NOT NULL AND j.slots @> ARRAY[p_slot] AND l.club_id=p_club
 AND o->>'kind'='ride' AND o->>'status'='CONFIRMED' AND o->>'resource'=i.resource::text
 AND o#>>'{slots,0,id}'=p_slot::text AND x.state IS DISTINCT FROM 'CANCELLED';
 IF distinct_orders<>i.reserved OR jsonb_array_length(rows_json)<>i.reserved
 THEN RAISE EXCEPTION 'pickup inventory mismatch'; END IF;
 RETURN jsonb_build_object('club',p_club,'slot',p_slot,'pickup',i.starts_at,'reserved',i.reserved,'orders',rows_json);
END $$;
REVOKE ALL ON FUNCTION public.assistant_ride_manifest(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_ride_manifest(uuid,uuid) TO authenticated;
COMMIT;
