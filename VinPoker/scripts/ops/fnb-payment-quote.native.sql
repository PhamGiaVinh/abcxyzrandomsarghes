-- Owned isolated TEST only; supply club_id, actor_id, foreign_actor.
-- Candidate must be installed in this transaction or on an owned test clone.
-- Native claim fixtures are NOT genuine Auth/HTTP/App evidence. Always rollback.
\set ON_ERROR_STOP on
BEGIN;
DO $$BEGIN
 IF coalesce((SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()),'')
  <> 'vinpoker-owned-v06-quote-20261209'
 THEN RAISE EXCEPTION 'owned_fnb_quote_fixture_required';END IF;
END $$;
SELECT set_config('test.fnb.club',:'club_id',true),set_config('test.fnb.actor',:'actor_id',true),
 set_config('test.fnb.foreign',:'foreign_actor',true),set_config('test.fnb.menu',gen_random_uuid()::text,true),
 set_config('test.fnb.ingredient',gen_random_uuid()::text,true);
CREATE FUNCTION pg_temp.quote_check(value boolean,label text)RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF value IS DISTINCT FROM true THEN RAISE EXCEPTION 'quote_test_failed: %',label;END IF;RAISE NOTICE 'QUOTE_PASS: %',label;END $$;
CREATE FUNCTION pg_temp.quote_actor(actor uuid)RETURNS void LANGUAGE plpgsql AS $$
DECLARE sid uuid;
BEGIN
 SELECT id INTO sid FROM auth.sessions WHERE user_id=actor ORDER BY created_at DESC LIMIT 1;
 IF sid IS NULL THEN RAISE EXCEPTION 'existing_test_session_required';END IF;
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','session_id',sid,
  'exp',extract(epoch FROM clock_timestamp())+600)::text,true);
END $$;
INSERT INTO public.fnb_ingredients(id,club_id,name,stock_unit,on_hand,avg_unit_cost)
 VALUES(current_setting('test.fnb.ingredient')::uuid,:'club_id','TEST quote stock','unit',10,10000);
INSERT INTO public.fnb_menu_items(id,club_id,name,price_vnd,tracks_inventory)
 VALUES(current_setting('test.fnb.menu')::uuid,:'club_id','TEST quote item',50000,true);
INSERT INTO public.fnb_recipe_items(club_id,menu_item_id,ingredient_id,qty)
 VALUES(:'club_id',current_setting('test.fnb.menu')::uuid,current_setting('test.fnb.ingredient')::uuid,1);
SELECT pg_temp.quote_actor(:'actor_id');
SET LOCAL ROLE authenticated;
DO $$DECLARE r jsonb;q jsonb;BEGIN
 r:=public.fnb_create_order(current_setting('test.fnb.club')::uuid,'counter',NULL,'TEST quote',NULL,
  jsonb_build_array(jsonb_build_object('menu_item_id',current_setting('test.fnb.menu'),'qty',2)),gen_random_uuid()::text,NULL,NULL);
 PERFORM pg_temp.quote_check(r->>'status'='ok','pending constructor');
 PERFORM set_config('test.fnb.order',r->>'order_id',true);
 q:=public.fnb_get_payment_quote_v1((r->>'order_id')::uuid);
 PERFORM pg_temp.quote_check((q->>'subtotal_vnd')::bigint=100000 AND q->>'status'='pending','original quote 100k');
 PERFORM set_config('test.fnb.original',q::text,true);
END $$;
RESET ROLE;
UPDATE public.fnb_menu_items SET price_vnd=60000 WHERE id=current_setting('test.fnb.menu')::uuid;
SET LOCAL ROLE authenticated;
DO $$DECLARE oid uuid:=current_setting('test.fnb.order')::uuid;q jsonb:=current_setting('test.fnb.original')::jsonb;r jsonb;BEGIN
 BEGIN
  PERFORM public.fnb_mark_quote_paid_v1(oid,q->>'quote_hash');RAISE EXCEPTION 'stale_quote_accepted';
 EXCEPTION WHEN SQLSTATE 'PT409' THEN
  IF SQLERRM<>'FNB_QUOTE_CHANGED'THEN RAISE;END IF;
 END;
 PERFORM pg_temp.quote_check((SELECT status='pending'AND subtotal_vnd=100000 FROM public.fnb_orders WHERE id=oid)
  AND NOT EXISTS(SELECT 1 FROM public.fnb_stock_movements WHERE ref_type='order'AND ref_id=oid)
  AND NOT EXISTS(SELECT 1 FROM public.fnb_order_events WHERE order_id=oid AND action='paid'),'stale quote no money or stock');
 r:=public.fnb_mark_paid(oid);
 PERFORM pg_temp.quote_check(r->>'error'='FNB_QUOTE_REQUIRED','legacy counter cannot bypass quote');
 q:=public.fnb_get_payment_quote_v1(oid);
 PERFORM pg_temp.quote_check((q->>'subtotal_vnd')::bigint=120000,'fresh quote 120k');
 r:=public.fnb_mark_quote_paid_v1(oid,q->>'quote_hash');
 PERFORM pg_temp.quote_check(r->>'status'='ok'AND(r->>'subtotal_vnd')::bigint=120000
  AND r->>'quote_hash'=q->>'quote_hash'AND(r->>'idempotent')::boolean=false,'matching paid receipt');
 r:=public.fnb_mark_quote_paid_v1(oid,q->>'quote_hash');
 PERFORM pg_temp.quote_check((r->>'idempotent')::boolean=true,'verified payment retry');
 r:=public.fnb_mark_paid(oid);
 PERFORM pg_temp.quote_check((r->>'idempotent')::boolean=true,'legacy paid retry retained');
 PERFORM pg_temp.quote_check((SELECT count(*)=1 FROM public.fnb_stock_movements WHERE ref_type='order'AND ref_id=oid)
  AND(SELECT count(*)=1 FROM public.fnb_order_events WHERE order_id=oid AND action='paid')
  AND(SELECT subtotal_vnd=120000 AND cogs_vnd=20000 FROM public.fnb_orders WHERE id=oid)
  AND(SELECT on_hand=8 FROM public.fnb_ingredients WHERE id=current_setting('test.fnb.ingredient')::uuid),
  'one sale one stock event exact COGS and conservation');
 PERFORM set_config('test.fnb.paid',q::text,true);
END $$;
RESET ROLE;
UPDATE public.fnb_menu_items SET price_vnd=70000 WHERE id=current_setting('test.fnb.menu')::uuid;
SET LOCAL ROLE authenticated;
DO $$DECLARE q jsonb:=current_setting('test.fnb.paid')::jsonb;r jsonb;BEGIN
 r:=public.fnb_get_payment_quote_v1((q->>'order_id')::uuid);
 PERFORM pg_temp.quote_check(r->>'status'='paid'AND r->>'quote_hash'=q->>'quote_hash'
  AND(r->>'subtotal_vnd')::bigint=120000,'paid price frozen after live menu change');
END $$;
DO $$DECLARE q jsonb:=current_setting('test.fnb.paid')::jsonb;r jsonb;BEGIN
 r:=public.fnb_mark_shipped((q->>'order_id')::uuid,NULL);
 PERFORM pg_temp.quote_check(r->>'status'='ok','kitchen completion before ACK recovery');
 r:=public.fnb_get_payment_quote_v1((q->>'order_id')::uuid);
 PERFORM pg_temp.quote_check(r->>'status'='shipped'AND r->>'quote_hash'=q->>'quote_hash'
  AND(r->>'subtotal_vnd')::bigint=120000,'shipped receipt retains frozen price');
 r:=public.fnb_mark_quote_paid_v1((q->>'order_id')::uuid,q->>'quote_hash');
 PERFORM pg_temp.quote_check(r->>'status'='ok'AND(r->>'idempotent')::boolean=true
  AND r->>'quote_hash'=q->>'quote_hash'AND(r->>'subtotal_vnd')::bigint=120000
  AND(SELECT count(*)=1 FROM public.fnb_stock_movements WHERE ref_type='order'AND ref_id=(q->>'order_id')::uuid)
  AND(SELECT count(*)=1 FROM public.fnb_order_events WHERE order_id=(q->>'order_id')::uuid AND action='paid'),
  'payment retry after kitchen ships cannot collect twice');
END $$;
RESET ROLE;
SELECT pg_temp.quote_actor(:'foreign_actor');
SET LOCAL ROLE authenticated;
DO $$BEGIN
 BEGIN
  PERFORM public.fnb_get_payment_quote_v1(current_setting('test.fnb.order')::uuid);
  RAISE EXCEPTION 'foreign_actor_read_quote';
 EXCEPTION WHEN insufficient_privilege THEN
  IF SQLERRM<>'FNB_PAYMENT_FORBIDDEN'THEN RAISE;END IF;
 END;
 PERFORM pg_temp.quote_check(true,'foreign actor denied');
END $$;
RESET ROLE;
SELECT pg_temp.quote_check((SELECT md5(prosrc)='e3f030ae5def8b839db664eca73fd38e'
 FROM pg_proc WHERE oid='floor_private.fnb_mark_paid_quote_core_v1(uuid,text)'::regprocedure),'original payment core exact');
ROLLBACK;
