-- Day-level evidence only. A table label or a player's registration does not allocate an order.
BEGIN;
CREATE FUNCTION public.assistant_food_support(snapshot jsonb,operating jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE STRICT SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 -- Require matched inventory, unique paid lines and the same receipt set as the native ledger.
 IF snapshot->'foodMargins' IS NULL OR public.assistant_food_margin(snapshot,operating)
    IS DISTINCT FROM snapshot->'foodMargins' THEN RETURN NULL; END IF;
 WITH costs AS (
   SELECT * FROM jsonb_to_recordset(snapshot#>'{foodCosts,rows}')
     x(id uuid,comp boolean,sale boolean,cancel boolean,cost numeric,returned numeric)
 ), ledger AS (
   SELECT * FROM jsonb_to_recordset(operating->'food') y(id uuid,paid numeric,cancelled numeric)
 ), evidence AS (
   SELECT c.id,c.comp,c.cost,
     CASE WHEN c.comp THEN 0 WHEN c.sale THEN l.paid ELSE l.cancelled END price,
     (CASE WHEN c.sale THEN c.cost ELSE 0 END)-c.returned net,
     c.comp OR (l.paid BETWEEN 0 AND 9007199254740991 AND l.cancelled BETWEEN 0 AND 9007199254740991
       AND l.paid=trunc(l.paid) AND l.cancelled=trunc(l.cancelled)
       AND (NOT (c.sale AND c.cancel) OR l.paid=l.cancelled)) valid
   FROM costs c LEFT JOIN ledger l USING(id)
 ), relevant AS (
   SELECT * FROM evidence WHERE comp OR price<cost
 )
 SELECT jsonb_build_object('artifact',operating->'artifact',
   'net',coalesce(sum(net),0),'belowNet',coalesce(sum(net) FILTER(WHERE NOT comp),0),
   'rows',coalesce(jsonb_agg(jsonb_build_object('id',id,'price',price,'net',net,
     'kind',CASE WHEN comp THEN 'comp' ELSE 'below' END) ORDER BY id),'[]'::jsonb))
 INTO result FROM relevant
 HAVING NOT EXISTS(SELECT FROM evidence WHERE valid IS NOT TRUE)
   AND abs(coalesce(sum(net),0))<=9007199254740991
   AND abs(coalesce(sum(net) FILTER(WHERE NOT comp),0))<=9007199254740991;
 RETURN result;
EXCEPTION WHEN data_exception THEN RETURN NULL;
END $$;

CREATE FUNCTION public.assistant_capture_food_support() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE evidence jsonb;
BEGIN
 NEW.report:=NEW.report-'foodSupport';
 evidence:=public.assistant_food_support(NEW.report,NEW.operating_sources);
 IF evidence IS NOT NULL THEN NEW.report:=NEW.report||jsonb_build_object('foodSupport',evidence); END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_food_support(jsonb,jsonb),public.assistant_capture_food_support()
 FROM PUBLIC,anon,authenticated,service_role;
-- Run after assistant_capture_verified_food_totals_margin, on new assistant reports only.
CREATE TRIGGER assistant_capture_verified_food_totals_support BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_capture_food_support();
COMMIT;
