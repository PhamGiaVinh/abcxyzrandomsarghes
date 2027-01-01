-- Extend only verified net totals. Do not imply a cash refund from a cancelled order.
BEGIN;
ALTER FUNCTION public.assistant_owner_food_revenue(jsonb) RENAME TO assistant_food_net_before_breakdown;
CREATE FUNCTION public.assistant_owner_food_revenue(snapshot jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE STRICT SET search_path='' AS $$
DECLARE totals jsonb; parts jsonb;
BEGIN
 totals:=public.assistant_food_net_before_breakdown(snapshot);
 IF totals IS NULL THEN RETURN NULL; END IF;
 SELECT jsonb_object_agg(origin,jsonb_build_object(
   'sales',s->'sales','reversals',s->'reversals','priorPeriodReversals',s->'priorPeriodReversals'
 )) INTO parts FROM (VALUES ('bot',snapshot->'foodSales'),('assisted',snapshot->'assistedFoodSales')) v(origin,s);
 RETURN totals||jsonb_build_object('breakdown',parts);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_food_revenue(jsonb),
 public.assistant_food_net_before_breakdown(jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
