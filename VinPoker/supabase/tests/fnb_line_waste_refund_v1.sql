-- Isolated TEST only. A paid order, two distinct lines, shared stock.
BEGIN;
DO $test$
DECLARE
 c uuid; actor_id uuid; oid1 uuid; a uuid; b uuid; ing uuid; item uuid; r jsonb; first_result jsonb;
BEGIN
 SELECT distinct club_id INTO STRICT c FROM public.fnb_menu_items;
 SELECT owner_id INTO STRICT actor_id FROM public.clubs WHERE id=c;
 INSERT INTO public.fnb_ingredients(club_id,name,stock_unit,on_hand,avg_unit_cost)
 VALUES(c,'TEST waste ingredient','unit',10,5000) RETURNING id INTO ing;
 INSERT INTO public.fnb_orders(club_id,status,source,created_by,subtotal_vnd,payment_method)
 VALUES(c,'pending','counter',actor_id,0,'cash') RETURNING id INTO oid1;
 FOR n IN 1..2 LOOP
  INSERT INTO public.fnb_menu_items(club_id,name,price_vnd,is_active)
  VALUES(c,'TEST waste '||n,30000+n,true) RETURNING id INTO item;
  INSERT INTO public.fnb_recipe_items(club_id,menu_item_id,ingredient_id,qty) VALUES(c,item,ing,1);
  INSERT INTO public.fnb_order_items(order_id,club_id,menu_item_id,name_snapshot,qty,unit_price_snapshot,line_status)
  VALUES(oid1,c,item,'TEST waste '||n,n,30000+n,'pending') RETURNING id INTO b;
  IF n=1 THEN a:=b; END IF;
 END LOOP;
 PERFORM set_config('request.jwt.claim.sub',actor_id::text,true);
 r:=public.fnb_mark_paid(oid1);
 IF r->>'status' IS DISTINCT FROM 'ok' THEN RAISE EXCEPTION 'payment failed %',r->>'error'; END IF;
 PERFORM set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
 r:=public.fnb_cancel_prepared_line(oid1,b,'TEST');
 IF r->>'error' IS DISTINCT FROM 'Forbidden' THEN RAISE EXCEPTION 'foreign actor'; END IF;
 PERFORM set_config('request.jwt.claim.sub',actor_id::text,true);
 first_result:=public.fnb_cancel_prepared_line(oid1,b,'TEST');
 IF first_result->>'refund_due_vnd' IS DISTINCT FROM '60004'
 OR public.fnb_cancel_prepared_line(oid1,b,'TEST') IS DISTINCT FROM first_result
 THEN RAISE EXCEPTION 'wrong refund or retry %',first_result->>'error'; END IF;
 IF NOT EXISTS(SELECT FROM public.fnb_order_items WHERE id=a AND line_status='paid')
 OR NOT EXISTS(SELECT FROM public.fnb_order_items WHERE id=b AND line_status='cancelled')
 OR NOT EXISTS(SELECT FROM public.fnb_orders WHERE id=oid1 AND status='paid' AND subtotal_vnd=90005 AND cogs_vnd=15000)
 OR NOT EXISTS(SELECT FROM floor_private.fnb_line_waste_refund_v1 WHERE line_id=b AND waste_cost=10000 AND refund_due_vnd=60004)
 THEN RAISE EXCEPTION 'wrong line, cost or order'; END IF;
 BEGIN
  PERFORM public.fnb_cancel_order(oid1,'TEST');
  RAISE EXCEPTION 'whole cancellation allowed';
 EXCEPTION WHEN check_violation THEN
  IF SQLERRM <> 'fnb_partial_refund_exists' THEN RAISE; END IF;
 END;
 r:=public.fnb_mark_shipped(oid1,a);
 IF r->>'all_shipped' IS DISTINCT FROM 'true' OR
 NOT EXISTS(SELECT FROM public.fnb_ingredients WHERE id=ing AND on_hand=7)
 OR (SELECT count(*) FROM public.fnb_stock_movements WHERE ref_id=oid1)<>1
 THEN RAISE EXCEPTION 'shipping or inventory mismatch'; END IF;
 -- Report revision 373 plus line waste recognition. Refund is due, no cash event.
 DECLARE
  sale_at timestamptz:=(SELECT paid_at FROM public.fnb_orders WHERE id=oid1);
  end_at timestamptz:=clock_timestamp();
  summary jsonb:=public.fnb_get_report(sale_at,end_at,c);
  attribution jsonb:=public.fnb_get_source_attribution_v1(c,sale_at,end_at);
 BEGIN
  IF summary->>'revenue' IS DISTINCT FROM '30001'
   OR (summary->>'cogs')::numeric IS DISTINCT FROM 15000
   OR (summary->>'grossProfit')::numeric IS DISTINCT FROM 15001
   OR jsonb_array_length(summary->'topItems') IS DISTINCT FROM 1
   OR summary#>>'{topItems,0,name}' IS DISTINCT FROM 'TEST waste 1'
   OR summary#>>'{byTable,0,revenue}' IS DISTINCT FROM '30001'
   OR summary#>>'{byPlayer,0,revenue}' IS DISTINCT FROM '30001'
   OR (attribution#>>'{totals,contribution}')::numeric IS DISTINCT FROM 15001
   OR public.fnb_get_report(sale_at,sale_at,c)->>'revenue' IS DISTINCT FROM '90005'
   OR public.fnb_get_report(sale_at+interval '1 microsecond',end_at,c)->>'revenue' IS DISTINCT FROM '-60004'
  THEN RAISE EXCEPTION 'line waste reporting mismatch'; END IF;
 END;
 -- Owner finance includes both sale and refund only when F&B is in club net.
 DECLARE
  sale_at timestamptz:=(SELECT paid_at FROM public.fnb_orders WHERE id=oid1);
  end_at timestamptz:=clock_timestamp();
  owner_report jsonb;
 BEGIN
  INSERT INTO public.fnb_settings(club_id,fnb_in_club_net) VALUES(c,true)
   ON CONFLICT(club_id) DO UPDATE SET fnb_in_club_net=true;
  owner_report:=public.get_club_finance_summary(sale_at,end_at,c);
  IF (owner_report#>>'{revenue,fnb}')::numeric IS DISTINCT FROM 30001
   OR (owner_report#>>'{cost,fnbCogs}')::numeric IS DISTINCT FROM 15000
   OR (owner_report#>>'{perClub,0,net}')::numeric IS DISTINCT FROM 15001
   OR (owner_report#>>'{trend,0,revenue}')::numeric IS DISTINCT FROM 30001
   OR (public.get_club_finance_summary(sale_at+interval '1 microsecond',end_at,c)#>>'{revenue,fnb}')::numeric IS DISTINCT FROM -60004
  THEN RAISE EXCEPTION 'owner line waste recognition mismatch'; END IF;
  UPDATE public.fnb_settings SET fnb_in_club_net=false WHERE club_id=c;
  owner_report:=public.get_club_finance_summary(sale_at,end_at,c);
  IF (owner_report#>>'{revenue,fnb}')::numeric IS DISTINCT FROM 0
   OR (owner_report#>>'{cost,fnbCogs}')::numeric IS DISTINCT FROM 0
   OR (owner_report->>'net')::numeric IS DISTINCT FROM 0
  THEN RAISE EXCEPTION 'owner F&B disabled mismatch'; END IF;
 END;
END $test$;
ROLLBACK;
