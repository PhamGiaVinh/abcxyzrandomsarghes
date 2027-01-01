-- Run under --food-native only, with all three assistant tables locked.
BEGIN;
SET LOCAL lock_timeout='1s';
SET LOCAL statement_timeout='8s';
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; menu uuid:=gen_random_uuid();
 oid uuid:=gen_random_uuid(); lo timestamptz:=clock_timestamp(); r jsonb;
BEGIN
 IF current_database()<>'vp_ai_00' OR current_user<>'vp_fixture' THEN RAISE EXCEPTION 'local only'; END IF;
 INSERT INTO public.fnb_menu_items VALUES(menu,a,35000,false);
 INSERT INTO public.fnb_orders(id,club_id,client_request_id,source,status,subtotal_vnd)
 VALUES(oid,a,'ordinary-'||oid,'counter','pending',35000);
 INSERT INTO public.fnb_order_items(order_id,club_id,menu_item_id,name_snapshot,qty,unit_price_snapshot)
 VALUES(oid,a,menu,'TEST',1,35000);
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 r:=public.fnb_mark_paid(oid);
 IF r->>'status' IS DISTINCT FROM 'ok' OR r->>'subtotal_vnd' IS DISTINCT FROM '35000'
 OR public.fnb_get_report(lo,clock_timestamp(),a)->>'revenue' IS DISTINCT FROM '35000'
 THEN RAISE EXCEPTION 'counter sale failed'; END IF;
 r:=public.fnb_cancel_order(oid,'TEST');
 IF r->>'status' IS DISTINCT FROM 'ok' OR public.fnb_get_report(lo,clock_timestamp(),a)->>'revenue' IS DISTINCT FROM '0'
 THEN RAISE EXCEPTION 'counter cancellation failed'; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM public.fnb_order_events WHERE order_id=oid)<>2
 THEN RAISE EXCEPTION 'counter receipts'; END IF;
END $$;
ROLLBACK;
