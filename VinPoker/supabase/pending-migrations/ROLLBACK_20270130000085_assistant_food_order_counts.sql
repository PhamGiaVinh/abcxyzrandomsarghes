-- Owner aggregates only. Leave delivery receipts and existing grants unchanged.
BEGIN;
DO $$ BEGIN
 IF (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
     FROM pg_proc WHERE oid='public.assistant_owner_food_revenue(jsonb)'::regprocedure)
     IS DISTINCT FROM '968a0c599b77bb6d4ee2071ae810b3156cf2629d72d8a3a1b0acb1d436cf91d0'
 THEN RAISE EXCEPTION 'food revenue definition drift'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.assistant_owner_food_revenue(snapshot jsonb) RETURNS jsonb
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
COMMIT;
