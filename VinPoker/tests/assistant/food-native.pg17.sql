-- Local PG17 bootstrap guard inherited from knowledge.pg17.sql. No external provider.
\i tests/assistant/booking-owner-http.pg17.sql
\i tests/assistant/food-sales.pg17.sql
BEGIN;
CREATE SCHEMA IF NOT EXISTS floor_private;
-- Lock contract from migration 278. Other dependencies below are fixture-only.
CREATE FUNCTION floor_private.fnb_cash_event_gate_v1(p_club_id uuid)
RETURNS void LANGUAGE sql STRICT SECURITY INVOKER SET search_path='' AS $$
 SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('fnb-cash-shift:'||p_club_id::text,718));
$$;
REVOKE ALL ON FUNCTION floor_private.fnb_cash_event_gate_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.is_club_owner(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$
 SELECT EXISTS(SELECT FROM public.clubs WHERE owner_id=$1 AND id=$2)
$$;
CREATE FUNCTION public.is_club_fnb_kind(uuid,uuid,text) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.fnb_club_ids(uuid) RETURNS SETOF uuid LANGUAGE sql AS $$ SELECT id FROM public.clubs WHERE owner_id=$1 $$;
CREATE TYPE public.fnb_order_source AS ENUM ('counter','table');
CREATE TYPE public.fnb_order_status AS ENUM ('pending','paid','shipped','cancelled','expired');
ALTER TABLE public.fnb_orders ADD COLUMN source public.fnb_order_source DEFAULT 'table',
 ADD COLUMN cogs_vnd bigint, ADD COLUMN updated_at timestamptz, ADD COLUMN created_at timestamptz DEFAULT now(),
 ADD COLUMN created_by uuid, ADD COLUMN cancel_reason text, ADD COLUMN table_ref uuid, ADD COLUMN player_ref uuid;
ALTER TABLE public.fnb_order_events ADD COLUMN metadata jsonb, ADD COLUMN created_at timestamptz DEFAULT now();
CREATE TABLE public.fnb_order_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid,club_id uuid,
 menu_item_id uuid,name_snapshot text,qty integer,unit_price_snapshot bigint,unit_cost_snapshot numeric,
 shipped_at timestamptz,line_status text DEFAULT 'pending');
CREATE TABLE public.fnb_menu_items(id uuid PRIMARY KEY,club_id uuid,price_vnd bigint,tracks_inventory boolean);
CREATE TABLE public.fnb_settings(club_id uuid,restock_on_shipped_cancel boolean);
CREATE TABLE public.fnb_recipe_items(menu_item_id uuid,ingredient_id uuid,qty numeric);
CREATE TABLE public.fnb_ingredients(id uuid PRIMARY KEY,club_id uuid,name text,on_hand numeric,avg_unit_cost numeric,
 version integer DEFAULT 0,updated_at timestamptz,stock_unit text,low_stock_threshold numeric,is_active boolean DEFAULT true);
CREATE TABLE public.fnb_stock_movements(club_id uuid,ingredient_id uuid,delta numeric,reason text,unit_cost numeric,
 balance_after numeric,ref_type text,ref_id uuid,actor uuid,details jsonb);
\i supabase/migrations/20270128000304_fnb_cancel_snapshot_cost_v1.sql
COMMIT;
\i supabase/pending-migrations/20270129000098_assistant_food_price_guard.sql
BEGIN;
-- Time window scoped to this transaction, avoiding edits to native timestamps.
CREATE TEMP TABLE digest_window(club_id uuid,report jsonb);
CREATE TRIGGER verified_totals BEFORE INSERT ON digest_window FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_food_totals();
CREATE TRIGGER capture BEFORE INSERT ON digest_window FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_food_sales();
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; u uuid:='91000000-0000-4000-8000-000000000001';
 menu uuid:=gen_random_uuid(); ing uuid:=gen_random_uuid(); oid uuid; q uuid; link_id uuid; rid uuid;
 lo timestamptz:=clock_timestamp(); hi timestamptz; r jsonb; s jsonb; n int;
BEGIN
 SELECT binding,registration_id INTO STRICT link_id,rid FROM public.assistant_fnb_quotes WHERE request_id=1;
 INSERT INTO public.fnb_ingredients(id,club_id,name,on_hand,avg_unit_cost) VALUES(ing,a,'fixture',10,3000);
 INSERT INTO public.fnb_menu_items VALUES(menu,a,20000,true);
 INSERT INTO public.fnb_recipe_items VALUES(menu,ing,2);
 FOR n IN 1..4 LOOP
   oid:=gen_random_uuid(); q:=gen_random_uuid();
   INSERT INTO public.fnb_orders(id,club_id,client_request_id,status,subtotal_vnd) VALUES(oid,a,CASE WHEN n=3 THEN 'walk-in' ELSE 'assistant:'||q END,'pending',40000);
   INSERT INTO public.fnb_order_items(order_id,club_id,menu_item_id,name_snapshot,qty,unit_price_snapshot)
   VALUES(oid,a,menu,'fixture',2,20000);
   IF n<>3 THEN
   INSERT INTO public.assistant_fnb_quotes(id,binding,registration_id,request_id,destination,terms,expires_at,order_id,confirmed_at)
   VALUES(q,link_id,rid,500+n,'{}',jsonb_build_object('currency','VND','method','cash','total',40000,'lines',jsonb_build_array(jsonb_build_object('menu_item_id',menu,'qty',2,'name','fixture','price',20000))),lo+interval '1 hour',oid,lo);
   END IF;
   IF n=2 THEN UPDATE public.fnb_menu_items SET price_vnd=21000 WHERE id=menu; END IF;
   IF n=4 THEN
     -- Same total, different quantity and unit price must also be rejected.
     UPDATE public.fnb_menu_items SET price_vnd=40000 WHERE id=menu;
     UPDATE public.fnb_order_items SET qty=1 WHERE order_id=oid;
   END IF;
   SET LOCAL ROLE authenticated;
   PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
   IF public.fnb_mark_paid(oid)->>'error' IS DISTINCT FROM 'Forbidden' THEN RAISE EXCEPTION 'unauthorized'; END IF;
   PERFORM set_config('request.jwt.claim.sub',u::text,true);
   IF n IN (2,4) THEN
     BEGIN
       PERFORM public.fnb_mark_paid(oid);
       RAISE EXCEPTION 'accepted unconfirmed price';
     EXCEPTION WHEN check_violation THEN
       IF SQLERRM<>'ASSISTANT_QUOTE_CHANGED' THEN RAISE; END IF;
     END;
     RESET ROLE;
     IF (SELECT on_hand FROM public.fnb_ingredients WHERE id=ing) IS DISTINCT FROM (CASE WHEN n=4 THEN 6 ELSE 10 END)
       OR EXISTS(SELECT FROM public.fnb_stock_movements WHERE ref_id=oid)
       OR EXISTS(SELECT FROM public.fnb_order_events WHERE order_id=oid)
       OR EXISTS(SELECT FROM floor_private.fnb_paid_line_snapshot_v1 WHERE order_id=oid)
       OR NOT EXISTS(SELECT FROM public.fnb_orders WHERE id=oid AND status='pending' AND paid_at IS NULL AND subtotal_vnd=40000)
       OR NOT EXISTS(SELECT FROM public.fnb_order_items WHERE order_id=oid AND unit_price_snapshot=20000)
     THEN RAISE EXCEPTION 'price guard leaked writes'; END IF;
     CONTINUE;
   END IF;
   r:=public.fnb_mark_paid(oid);
   IF r->>'status' IS DISTINCT FROM 'ok' OR public.fnb_mark_paid(oid)->>'idempotent' IS DISTINCT FROM 'true'
   THEN RAISE EXCEPTION 'payment %',r; END IF;
   hi:=clock_timestamp()+interval '1 microsecond';
   r:=public.fnb_get_report(lo,hi-interval '1 microsecond',a);
   RESET ROLE;
   INSERT INTO digest_window VALUES(a,jsonb_build_object('start',lo,'endExclusive',hi)) RETURNING report->'foodSales' INTO s;
   IF n=3 THEN
     IF r->>'revenue' IS DISTINCT FROM '42000' OR s->>'sales' IS DISTINCT FROM '40000'
     OR s->>'reversals' IS DISTINCT FROM '40000' THEN RAISE EXCEPTION 'walk-in regression %',s; END IF;
     CONTINUE;
   END IF;
   IF r->>'revenue' IS DISTINCT FROM '40000' OR r->>'revenue' IS DISTINCT FROM s->>'sales'
   OR s->>'reversals' IS DISTINCT FROM '0' OR (SELECT on_hand FROM public.fnb_ingredients WHERE id=ing)<>6
   THEN RAISE EXCEPTION 'sale mismatch % %',r,s; END IF;
   SET LOCAL ROLE authenticated;
   r:=public.fnb_cancel_order(oid,'TEST');
   IF r->>'status' IS DISTINCT FROM 'ok' OR public.fnb_cancel_order(oid,'TEST')->>'idempotent' IS DISTINCT FROM 'true'
   THEN RAISE EXCEPTION 'cancellation %',r; END IF;
   hi:=clock_timestamp()+interval '1 microsecond';
   r:=public.fnb_get_report(lo,hi-interval '1 microsecond',a);
   RESET ROLE;
   INSERT INTO digest_window VALUES(a,jsonb_build_object('start',lo,'endExclusive',hi)) RETURNING report->'foodSales' INTO s;
   IF s->>'afterCancellations' IS DISTINCT FROM '0' OR s->>'priorPeriodReversals' IS DISTINCT FROM '0'
   OR r->>'revenue' IS DISTINCT FROM '0' OR s->>'reversals' IS DISTINCT FROM '40000'
   OR s->>'sales' IS DISTINCT FROM '40000' OR (SELECT on_hand FROM public.fnb_ingredients WHERE id=ing)<>10
   THEN RAISE EXCEPTION 'reversal mismatch % %',r,s; END IF;
 END LOOP;
END $$;
ROLLBACK;
SELECT 'PASS migration 304 native payment, replay, cancellation, stock, report, price drift and equal-total line mismatch';
