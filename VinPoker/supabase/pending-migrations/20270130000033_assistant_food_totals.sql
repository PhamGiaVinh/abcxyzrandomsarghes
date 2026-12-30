-- Reporting only. Run after the bot and staff receipt capture triggers.
-- A cancellation reduces the F&B ledger, it does not prove a cash refund.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_food_totals() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE k text; s jsonb; gross numeric; reductions numeric; prior numeric;
BEGIN
 FOREACH k IN ARRAY ARRAY['foodSales','assistedFoodSales'] LOOP
   s:=NEW.report->k;
   IF jsonb_typeof(s) IS DISTINCT FROM 'object' THEN CONTINUE; END IF;
   s:=s-'afterCancellations'-'priorPeriodReversals';
   IF s->'review'='[]'::jsonb AND jsonb_typeof(s->'sources')='array'
      AND jsonb_typeof(s->'sales')='number' AND jsonb_typeof(s->'reversals')='number' THEN
     SELECT coalesce(sum(amount) FILTER(WHERE sale),0),
            coalesce(sum(amount) FILTER(WHERE cancel IS NOT NULL),0),
            coalesce(sum(amount) FILTER(WHERE NOT sale AND cancel IS NOT NULL),0)
       INTO gross,reductions,prior
       FROM jsonb_to_recordset(s->'sources') AS receipt(amount numeric,sale boolean,cancel uuid);
     IF to_jsonb(gross)=s->'sales' AND to_jsonb(reductions)=s->'reversals'
        AND gross BETWEEN 0 AND 9007199254740991 AND reductions BETWEEN 0 AND 9007199254740991
        AND prior BETWEEN 0 AND reductions THEN
       s:=s||jsonb_build_object('afterCancellations',gross-reductions,'priorPeriodReversals',prior);
     END IF;
   END IF;
   NEW.report:=jsonb_set(NEW.report,ARRAY[k],s);
 END LOOP;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_food_totals() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_verified_food_totals BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_food_totals();
COMMIT;
