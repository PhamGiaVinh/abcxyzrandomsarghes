-- Isolated TEST only. Synthetic payment and cancellation, always roll back.
BEGIN;
SET LOCAL timezone='Asia/Ho_Chi_Minh';
DO $test$
DECLARE
 c uuid; actor_id uuid; oid1 uuid; b uuid; ing uuid; item uuid; r jsonb; first_result jsonb;
BEGIN
 c:=gen_random_uuid();actor_id:=gen_random_uuid();insert into auth.users(id) values(actor_id);insert into public.clubs(id,owner_id,name,region,status) values(c,actor_id,'TEST owner calendar','TEST','approved');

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
 END LOOP;
 PERFORM set_config('request.jwt.claim.sub',actor_id::text,true);
 insert into auth.sessions(id,user_id,created_at) values(actor_id,actor_id,now());
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor_id,'role','authenticated','session_id',actor_id,'exp',extract(epoch from now())::bigint+500,'is_anonymous',false)::text,true);
 r:=public.fnb_get_payment_quote_v1(oid1);
 if (r->>'subtotal_vnd')::bigint is distinct from 90005 then raise exception 'wrong subtotal';end if;
 r:=public.fnb_mark_quote_paid_v1(oid1,r->>'quote_hash');

 IF r->>'status' IS DISTINCT FROM 'ok' THEN RAISE EXCEPTION 'payment failed %',r->>'error'; END IF;
 insert into public.fnb_settings(club_id,fnb_in_club_net) values(c,true) on conflict(club_id) do update set fnb_in_club_net=true;

 SET LOCAL ROLE authenticated;
 r:=public.get_club_finance_summary_v2(current_date,current_date,c);
 IF (r#>>'{revenue,fnb}')::numeric IS DISTINCT FROM 90005 OR (r#>>'{cost,fnbCogs}')::numeric IS DISTINCT FROM 15000
 THEN RAISE EXCEPTION 'sale mismatch'; END IF;
 first_result:=public.fnb_cancel_prepared_line(oid1,b,'TEST waste');
 r:=public.fnb_cancel_prepared_line(oid1,b,'TEST waste');
 IF (r->>'refund_due_vnd')::numeric IS DISTINCT FROM 60004 OR r->>'refund_id' IS NULL
 OR r->>'refund_id' IS DISTINCT FROM first_result->>'refund_id'
 THEN RAISE EXCEPTION 'refund retry mismatch'; END IF;
 r:=public.get_club_finance_summary_v2(current_date,current_date,c);
 IF (r#>>'{revenue,fnb}')::numeric IS DISTINCT FROM 30001 OR (r#>>'{cost,fnbCogs}')::numeric IS DISTINCT FROM 15000
 OR (r->>'net')::numeric IS DISTINCT FROM 15001
 THEN RAISE EXCEPTION 'refund summary mismatch'; END IF;
 r:=public.get_club_finance_summary_v2(current_date-1,current_date-1,c);
 IF (r#>>'{revenue,fnb}')::numeric IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'outside period'; END IF;
 RESET ROLE;
 DECLARE
  other_actor uuid:=gen_random_uuid();
  other_club uuid:=gen_random_uuid();
 BEGIN
  INSERT INTO auth.users(id) VALUES(other_actor);
  INSERT INTO public.clubs(id,owner_id,name,region,status) VALUES(other_club,other_actor,'TEST other owner','TEST','approved');
  PERFORM set_config('request.jwt.claim.sub',other_actor::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',other_actor,'role','authenticated')::text,true);
  SET LOCAL ROLE authenticated;
  r:=public.get_club_finance_summary_v2(current_date,current_date,other_club);
  IF (r#>>'{revenue,fnb}')::numeric IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'other club revenue'; END IF;
  BEGIN
   PERFORM public.get_club_finance_summary_v2(current_date,current_date,c);
   RAISE EXCEPTION 'cross-club report allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;
 END;

 IF (SELECT on_hand FROM public.fnb_ingredients WHERE id=ing) IS DISTINCT FROM 7
 OR (SELECT count(*) FROM floor_private.fnb_line_waste_refund_v1 WHERE order_id=oid1 AND line_id=b AND club_id=c)<>1
 THEN RAISE EXCEPTION 'inventory or receipt mismatch'; END IF;
END $test$;
ROLLBACK;
