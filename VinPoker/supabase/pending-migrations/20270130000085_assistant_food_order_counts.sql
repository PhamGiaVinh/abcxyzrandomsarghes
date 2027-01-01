-- Owner aggregates only. Leave delivery receipts and existing grants unchanged.
BEGIN;
DO $$ BEGIN
 IF (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
     FROM pg_proc WHERE oid='public.assistant_owner_food_revenue(jsonb)'::regprocedure)
     IS DISTINCT FROM 'c85c08139bb00dda58add52b11e82ea270e40c9e4558c4bcab37a11ed0fd3651'
 THEN RAISE EXCEPTION 'food revenue definition drift'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.assistant_owner_food_revenue(snapshot jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE STRICT SET search_path='' AS $$
DECLARE totals jsonb; parts jsonb;
BEGIN
 totals:=public.assistant_food_net_before_breakdown(snapshot);
 IF totals IS NULL THEN RETURN NULL; END IF;
 SELECT jsonb_object_agg(origin,jsonb_build_object(
   -- The verified ledger already rejects duplicate orders and events across both groups.
   -- A sale reversed on the same day belongs to both flows, but is still one order.
   'orders',(SELECT jsonb_build_object(
     'paid',count(*) FILTER (WHERE sale),
     'cancelled',count(cancel),
     'prior',count(*) FILTER (WHERE NOT sale))
     FROM jsonb_to_recordset(s->'sources') AS x(sale boolean,cancel uuid)),
   'sales',s->'sales','reversals',s->'reversals','priorPeriodReversals',s->'priorPeriodReversals'
 )) INTO parts FROM (VALUES ('bot',snapshot->'foodSales'),('assisted',snapshot->'assistedFoodSales')) v(origin,s);
 RETURN totals||jsonb_build_object('breakdown',parts);
END $$;
COMMIT;
