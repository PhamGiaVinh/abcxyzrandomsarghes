-- Attribute only signed F&B amounts supported by the same frozen CRM, V2 and inventory evidence.
BEGIN;
CREATE FUNCTION public.assistant_food_margin(snapshot jsonb, operating jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE STRICT SET search_path='' AS $$
DECLARE costs jsonb:=snapshot->'foodCosts'; revenue jsonb; result jsonb; k text;
  orders jsonb; ids jsonb; n numeric; c numeric; valid boolean;
BEGIN
 IF (operating->>'artifact')::uuid IS NULL OR costs->'artifact' IS DISTINCT FROM operating->'artifact'
   OR jsonb_typeof(operating->'food') IS DISTINCT FROM 'array'
   OR jsonb_typeof(costs->'rows') IS DISTINCT FROM 'array'
   OR jsonb_typeof(costs->'net') IS DISTINCT FROM 'number'
   OR jsonb_typeof(costs->'compNet') IS DISTINCT FROM 'number' THEN RETURN NULL; END IF;
 revenue:=public.assistant_owner_food_revenue(snapshot);
 IF revenue IS NULL THEN RETURN NULL; END IF;
 WITH inventory AS (
   SELECT * FROM jsonb_to_recordset(costs->'rows') x(id uuid,comp boolean,sale boolean,cancel boolean,
     cost numeric,returned numeric,lines jsonb)
 ), ledger AS (
   SELECT * FROM jsonb_to_recordset(operating->'food') y(id uuid,paid numeric,cancelled numeric)
 ), items AS (
   SELECT key::uuid AS line FROM inventory CROSS JOIN LATERAL jsonb_array_elements_text(lines) x(key)
 )
 SELECT (SELECT count(*)=count(DISTINCT id) FROM inventory)
   AND (SELECT count(*)=count(DISTINCT id) FROM ledger)
   AND (SELECT count(*)=count(DISTINCT line) FROM items)
   AND NOT EXISTS(SELECT FROM inventory i FULL JOIN ledger l USING(id)
     WHERE (i.id IS NOT NULL AND i.comp=(l.id IS NULL) AND (i.sale OR i.cancel)
       AND jsonb_array_length(i.lines)>0 AND i.cost=trunc(i.cost) AND i.returned=trunc(i.returned)
       AND i.cost BETWEEN 0 AND 9007199254740991 AND i.returned BETWEEN 0 AND i.cost
       AND (i.cancel OR i.returned=0) AND (i.comp OR ((i.sale OR l.paid=0) AND (i.cancel OR l.cancelled=0)))) IS NOT TRUE)
   AND coalesce(sum((CASE WHEN sale THEN cost ELSE 0 END)-returned) FILTER(WHERE NOT comp),0)=(costs->>'net')::numeric
   AND coalesce(sum((CASE WHEN sale THEN cost ELSE 0 END)-returned) FILTER(WHERE comp),0)=(costs->>'compNet')::numeric
 INTO valid FROM inventory;
 IF valid IS NOT TRUE THEN RETURN NULL; END IF;
 result:=jsonb_build_object('artifact',operating->'artifact');
 FOREACH k IN ARRAY ARRAY['bot','assisted'] LOOP
   orders:=snapshot->(CASE k WHEN 'bot' THEN 'foodSales' ELSE 'assistedFoodSales' END)->'sources';
   SELECT coalesce(jsonb_agg(s."order" ORDER BY s."order"),'[]'::jsonb),
     coalesce(sum((CASE WHEN s.sale THEN i.cost ELSE 0 END)-i.returned),0),
     count(*)=count(*) FILTER(WHERE NOT i.comp AND i.sale=s.sale AND i.cancel=(s.cancel IS NOT NULL)
       AND l.paid=(CASE WHEN s.sale THEN s.amount ELSE 0 END)
       AND l.cancelled=(CASE WHEN s.cancel IS NOT NULL THEN s.amount ELSE 0 END))
   INTO ids,c,valid FROM jsonb_to_recordset(orders) s("order" uuid,sale boolean,cancel uuid,amount numeric)
   LEFT JOIN jsonb_to_recordset(costs->'rows') i(id uuid,comp boolean,sale boolean,cancel boolean,cost numeric,returned numeric)
     ON i.id=s."order"
   LEFT JOIN jsonb_to_recordset(operating->'food') l(id uuid,paid numeric,cancelled numeric) ON l.id=s."order";
   n:=(revenue->>k)::numeric;
   IF valid IS NOT TRUE OR greatest(abs(n-c),abs(c))>9007199254740991 THEN RETURN NULL; END IF;
   result:=result||jsonb_build_object(k,jsonb_build_object('ids',ids,'revenue',n,'cost',c,'difference',n-c));
 END LOOP;
 RETURN result;
EXCEPTION WHEN data_exception THEN RETURN NULL;
END $$;

CREATE FUNCTION public.assistant_capture_food_margin() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE summary jsonb;
BEGIN
 NEW.report:=NEW.report-'foodMargins';
 summary:=public.assistant_food_margin(NEW.report,NEW.operating_sources);
 IF summary IS NOT NULL THEN NEW.report:=NEW.report||jsonb_build_object('foodMargins',summary); END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_food_margin(jsonb,jsonb),public.assistant_capture_food_margin()
 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_verified_food_totals_margin BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_capture_food_margin();
COMMIT;
