-- Original receipts stay immutable. Rollback by stopping the six consumers
-- together; never serve the original-only receipts as current bookings.
BEGIN;
CREATE FUNCTION public.assistant_service_projection(p_journey uuid,p_original jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE items jsonb; active_total bigint;
BEGIN
 IF p_original->>'id' IS DISTINCT FROM p_journey::text OR p_original->'orders' IS NULL
 OR NOT EXISTS(SELECT FROM public.assistant_service_cancellations WHERE journey=p_journey)
 THEN RETURN p_original; END IF;
 SELECT jsonb_agg(CASE WHEN r.state IS NULL THEN o.item ELSE o.item||jsonb_build_object('cancellation',r.state) END ORDER BY o.seq),
 coalesce(sum((o.item->>'price')::bigint) FILTER(WHERE o.item->>'status'='CONFIRMED' AND r.state IS DISTINCT FROM 'CANCELLED'),0)
 INTO items,active_total FROM jsonb_array_elements(p_original->'orders') WITH ORDINALITY o(item,seq)
 LEFT JOIN public.assistant_service_cancellations r ON r.journey=p_journey AND r.order_id=(o.item->>'id')::uuid;
 RETURN p_original||jsonb_build_object('orders',items,'active_total',active_total);
END $$;
REVOKE ALL ON FUNCTION public.assistant_service_projection(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;

ALTER FUNCTION public.assistant_journey_status(uuid,bigint,bigint,uuid) RENAME TO assistant_journey_status_original;
REVOKE ALL ON FUNCTION public.assistant_journey_status_original(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_journey_status(p_club uuid,p_bot bigint,p_chat bigint,p_journey uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE raw jsonb;
BEGIN
 raw:=public.assistant_journey_status_original(p_club,p_bot,p_chat,p_journey);
 RETURN public.assistant_service_projection(p_journey,raw);
END $$;
REVOKE ALL ON FUNCTION public.assistant_journey_status(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_journey_status(uuid,bigint,bigint,uuid) TO service_role;

ALTER FUNCTION public.assistant_journey_confirm(uuid,bigint,bigint,uuid) RENAME TO assistant_journey_confirm_original;
REVOKE ALL ON FUNCTION public.assistant_journey_confirm_original(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_journey_confirm(p_club uuid,p_bot bigint,p_chat bigint,p_journey uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE raw jsonb;
BEGIN
 raw:=public.assistant_journey_confirm_original(p_club,p_bot,p_chat,p_journey);
 RETURN public.assistant_service_projection(p_journey,raw);
END $$;
REVOKE ALL ON FUNCTION public.assistant_journey_confirm(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_journey_confirm(uuid,bigint,bigint,uuid) TO service_role;

ALTER FUNCTION public.assistant_journey_cancel(uuid,bigint,bigint,uuid) RENAME TO assistant_journey_cancel_original;
REVOKE ALL ON FUNCTION public.assistant_journey_cancel_original(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_journey_cancel(p_club uuid,p_bot bigint,p_chat bigint,p_journey uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE raw jsonb;
BEGIN
 raw:=public.assistant_journey_cancel_original(p_club,p_bot,p_chat,p_journey);
 RETURN public.assistant_service_projection(p_journey,raw);
END $$;
REVOKE ALL ON FUNCTION public.assistant_journey_cancel(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_journey_cancel(uuid,bigint,bigint,uuid) TO service_role;

ALTER FUNCTION public.assistant_bundle_status(uuid,bigint,bigint,uuid) RENAME TO assistant_bundle_status_original;
REVOKE ALL ON FUNCTION public.assistant_bundle_status_original(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_bundle_status(p_club uuid,p_bot bigint,p_chat bigint,p_journey uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE raw jsonb;
BEGIN
 raw:=public.assistant_bundle_status_original(p_club,p_bot,p_chat,p_journey);
 IF raw#>'{result,services}' IS NULL THEN RETURN raw; END IF;
 RETURN jsonb_set(raw,'{result,services}',public.assistant_service_projection(p_journey,raw#>'{result,services}'));
END $$;
REVOKE ALL ON FUNCTION public.assistant_bundle_status(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_bundle_status(uuid,bigint,bigint,uuid) TO service_role;

ALTER FUNCTION public.assistant_bundle_confirm(uuid,bigint,bigint,uuid) RENAME TO assistant_bundle_confirm_original;
REVOKE ALL ON FUNCTION public.assistant_bundle_confirm_original(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_bundle_confirm(p_club uuid,p_bot bigint,p_chat bigint,p_journey uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE raw jsonb;
BEGIN
 raw:=public.assistant_bundle_confirm_original(p_club,p_bot,p_chat,p_journey);
 IF raw#>'{services}' IS NULL THEN RETURN raw; END IF;
 RETURN jsonb_set(raw,'{services}',public.assistant_service_projection(p_journey,raw#>'{services}'));
END $$;
REVOKE ALL ON FUNCTION public.assistant_bundle_confirm(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_bundle_confirm(uuid,bigint,bigint,uuid) TO service_role;

ALTER FUNCTION public.assistant_bundle_cancel(uuid,bigint,bigint,uuid) RENAME TO assistant_bundle_cancel_original;
REVOKE ALL ON FUNCTION public.assistant_bundle_cancel_original(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_bundle_cancel(p_club uuid,p_bot bigint,p_chat bigint,p_journey uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE raw jsonb;
BEGIN
 raw:=public.assistant_bundle_cancel_original(p_club,p_bot,p_chat,p_journey);
 IF raw#>'{services}' IS NULL THEN RETURN raw; END IF;
 RETURN jsonb_set(raw,'{services}',public.assistant_service_projection(p_journey,raw#>'{services}'));
END $$;
REVOKE ALL ON FUNCTION public.assistant_bundle_cancel(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_bundle_cancel(uuid,bigint,bigint,uuid) TO service_role;
COMMIT;
