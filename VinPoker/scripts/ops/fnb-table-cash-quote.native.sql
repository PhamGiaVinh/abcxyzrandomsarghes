-- Owned TEST V only; SQL claims, not genuine Auth. All effects roll back.
\set ON_ERROR_STOP on
BEGIN;
DO $$BEGIN IF coalesce((SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()),'')
 <>'vinpoker-owned-v06-table-cash-quote-20261209'THEN RAISE EXCEPTION 'owned_table_cash_quote_required';END IF;END $$;
SELECT set_config('test.cash.case',:'case_name',true),set_config('test.cash.club',:'club_id',true),set_config('test.cash.owner',:'owner_id',true),
 set_config('test.cash.server',:'server_id',true),set_config('test.cash.token_id',:'token_id',true);
CREATE FUNCTION pg_temp.cash_check(ok boolean,label text)RETURNS void LANGUAGE plpgsql AS $$BEGIN
 IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'CASH_QUOTE_TEST_FAILED: %',label;END IF;RAISE NOTICE 'CASH_QUOTE_PASS: %',label;END $$;
DO $$DECLARE ingredient uuid:=gen_random_uuid();menu uuid:=gen_random_uuid();tok text;cash jsonb;bank jsonb;actor uuid;claims jsonb;BEGIN
 INSERT INTO public.club_fnb_staff(club_id,user_id,kind)VALUES(current_setting('test.cash.club')::uuid,current_setting('test.cash.server')::uuid,'server');
 INSERT INTO public.fnb_ingredients(id,club_id,name,stock_unit,on_hand,avg_unit_cost)VALUES(ingredient,current_setting('test.cash.club')::uuid,'TEST cash ingredient '||ingredient::text,'unit',10,10000);
 INSERT INTO public.fnb_menu_items(id,club_id,name,price_vnd,tracks_inventory)VALUES(menu,current_setting('test.cash.club')::uuid,'TEST cash quote '||menu::text,50000,true);
 INSERT INTO public.fnb_recipe_items(club_id,menu_item_id,ingredient_id,qty)VALUES(current_setting('test.cash.club')::uuid,menu,ingredient,1);
 SELECT token INTO STRICT tok FROM public.fnb_table_qr_tokens WHERE id=current_setting('test.cash.token_id')::uuid;
 cash:=public.fnb_guest_create_order(tok,1::smallint,'TEST table cash quote',NULL,jsonb_build_array(jsonb_build_object('menu_item_id',menu,'qty',1)),'cash',gen_random_uuid()::text);
 bank:=public.fnb_guest_create_order(tok,1::smallint,'TEST bank cash admission',NULL,jsonb_build_array(jsonb_build_object('menu_item_id',menu,'qty',1)),'bank_transfer',gen_random_uuid()::text);
 IF cash->>'status'IS DISTINCT FROM'ok'OR bank->>'status'IS DISTINCT FROM'ok'THEN RAISE EXCEPTION 'cash_quote_fixture_creation_failed';END IF;
 PERFORM set_config('test.cash.order',cash->>'order_id',true);PERFORM set_config('test.cash.bank_order',bank->>'order_id',true);
 PERFORM set_config('test.cash.original_receipt',cash::text,true);PERFORM set_config('test.cash.ingredient',ingredient::text,true);
 UPDATE public.fnb_menu_items SET price_vnd=70000 WHERE id=menu;
 actor:=CASE WHEN current_setting('test.cash.case')='server_quote'THEN current_setting('test.cash.server')::uuid ELSE current_setting('test.cash.owner')::uuid END;
 claims:=jsonb_build_object('sub',actor,'role','authenticated','session_id',(SELECT id FROM auth.sessions WHERE user_id=actor ORDER BY created_at DESC LIMIT 1),'exp',extract(epoch FROM clock_timestamp())+600);
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);PERFORM set_config('request.jwt.claims',claims::text,true);
END $$;
SET LOCAL ROLE authenticated;
DO $$BEGIN IF current_setting('test.cash.case')='seat_changed'THEN
 PERFORM set_config('test.cash.before_quote',public.fnb_get_payment_quote_v1(current_setting('test.cash.order')::uuid)::text,true);
END IF;END $$;
RESET ROLE;
DO $$BEGIN IF current_setting('test.cash.case')='seat_changed'THEN
 UPDATE public.fnb_orders SET guest_seat=2 WHERE id=current_setting('test.cash.order')::uuid;
END IF;END $$;
SET LOCAL ROLE authenticated;
DO $$DECLARE name text:=current_setting('test.cash.case');cash uuid:=current_setting('test.cash.order')::uuid;bank uuid:=current_setting('test.cash.bank_order')::uuid;q jsonb;r jsonb;denied boolean:=false;BEGIN
 IF name='legacy_bank'THEN
  r:=public.fnb_mark_paid(bank,NULL);
  PERFORM pg_temp.cash_check(r->>'error'='FNB_PAYMENT_METHOD_NOT_CASH'AND(SELECT status='pending'AND paid_at IS NULL FROM public.fnb_orders WHERE id=bank),'legacy cash entry refuses pending bank');
 ELSIF name='quoted_bank'THEN
  BEGIN q:=public.fnb_get_payment_quote_v1(bank);r:=public.fnb_mark_quote_paid_v1(bank,q->>'quote_hash');
   denied:=r->>'error'='FNB_PAYMENT_METHOD_NOT_CASH';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
   IF SQLERRM<>'FNB_ORDER_NOT_PAYABLE'THEN RAISE;END IF;denied:=true;
  END;
  PERFORM pg_temp.cash_check(denied AND(SELECT status='pending'AND paid_at IS NULL FROM public.fnb_orders WHERE id=bank),'cash quote path refuses pending bank');
 ELSIF name='legacy_table_cash'THEN
  r:=public.fnb_mark_paid(cash,NULL);
  PERFORM pg_temp.cash_check(r->>'error'='FNB_QUOTE_REQUIRED'AND(SELECT status='pending'AND subtotal_vnd=50000 AND paid_at IS NULL FROM public.fnb_orders WHERE id=cash),'legacy table cash requires confirmed quote');
 ELSIF name='server_quote'THEN
  q:=public.fnb_get_payment_quote_v1(cash);
  PERFORM pg_temp.cash_check(q->>'source'='table'AND q->>'payment_method'='cash'AND(q->>'subtotal_vnd')::bigint=70000 AND(q->>'guest_seat')::integer=1,'server sees current70k cash quote and server-bound seat before payment');
  PERFORM pg_temp.cash_check((SELECT status='pending'AND subtotal_vnd=50000 AND paid_at IS NULL FROM public.fnb_orders WHERE id=cash),'quote read has no payment effects');
  r:=public.fnb_mark_quote_paid_v1(cash,q->>'quote_hash');
  PERFORM pg_temp.cash_check(r->>'status'='ok'AND(r->>'subtotal_vnd')::bigint=70000,'server explicit quote confirms70k');
  r:=public.fnb_mark_quote_paid_v1(cash,q->>'quote_hash');PERFORM pg_temp.cash_check((r->>'idempotent')::boolean,'same quote retry idempotent');
 ELSIF name='seat_changed'THEN
  q:=current_setting('test.cash.before_quote')::jsonb;
  BEGIN PERFORM public.fnb_mark_quote_paid_v1(cash,q->>'quote_hash');
  EXCEPTION WHEN SQLSTATE 'PT409' THEN IF SQLERRM<>'FNB_QUOTE_CHANGED'THEN RAISE;END IF;denied:=true;END;
  PERFORM pg_temp.cash_check(denied AND(SELECT status='pending'AND paid_at IS NULL FROM public.fnb_orders WHERE id=cash),'changed server seat invalidates old confirmation with no payment');
 ELSE RAISE EXCEPTION 'unknown_cash_quote_test_case';END IF;
END $$;
RESET ROLE;
DO $$DECLARE cash uuid:=current_setting('test.cash.order')::uuid;BEGIN
 IF current_setting('test.cash.case')='server_quote'THEN
  PERFORM pg_temp.cash_check((SELECT status='paid'AND subtotal_vnd=70000 AND cogs_vnd=10000 FROM public.fnb_orders WHERE id=cash)
   AND(SELECT on_hand=9 FROM public.fnb_ingredients WHERE id=current_setting('test.cash.ingredient')::uuid)
   AND(SELECT count(*)=1 FROM public.fnb_order_events WHERE order_id=cash AND action='paid'),'one70k sale/10kCOGS/stock10→9');
  PERFORM pg_temp.cash_check((SELECT result=current_setting('test.cash.original_receipt')::jsonb FROM floor_private.fnb_guest_request_receipts_v1 WHERE order_id=cash),'original50k guest creation receipt remains immutable');
 ELSE
  PERFORM pg_temp.cash_check((SELECT on_hand=10 FROM public.fnb_ingredients WHERE id=current_setting('test.cash.ingredient')::uuid),'rejected legacy/bank entry no stock effects');
 END IF;
END $$;
ROLLBACK;
