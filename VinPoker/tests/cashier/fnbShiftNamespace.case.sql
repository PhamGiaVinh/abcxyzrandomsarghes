-- Requires outer rollback and original current-parent namespace + quote migrations.
-- Existing TEST identities/sessions; SQL claims are not a genuine Auth-provider proof.
DO $setup$
DECLARE club uuid:=current_setting('test.fnb.namespace.club')::uuid;owner_id uuid:=current_setting('test.fnb.namespace.owner')::uuid;actor uuid:=current_setting('test.fnb.namespace.cashier')::uuid;s uuid;
BEGIN
 ASSERT public.is_club_owner(owner_id,club);
 ASSERT NOT public.is_club_owner(current_setting('test.fnb.namespace.foreign')::uuid,club);
 INSERT INTO public.club_fnb_staff(club_id,user_id,kind,granted_by)VALUES(club,actor,'cashier',owner_id);
 SELECT id INTO STRICT s FROM auth.sessions WHERE user_id=actor AND(not_after IS NULL OR not_after>clock_timestamp())ORDER BY created_at DESC LIMIT 1;
 PERFORM set_config('test.fnb.namespace.session',s::text,true);
 PERFORM set_config('test.fnb.namespace.menu',gen_random_uuid()::text,true);PERFORM set_config('test.fnb.namespace.ingredient',gen_random_uuid()::text,true);
 INSERT INTO public.fnb_menu_items(id,club_id,name,price_vnd,tracks_inventory)VALUES(current_setting('test.fnb.namespace.menu')::uuid,club,'TEST namespace tracked item',12000,true);
 INSERT INTO public.fnb_ingredients(id,club_id,name,stock_unit,on_hand,avg_unit_cost)VALUES(current_setting('test.fnb.namespace.ingredient')::uuid,club,'TEST namespace ingredient','unit',10,2000);
 INSERT INTO public.fnb_recipe_items(club_id,menu_item_id,ingredient_id,qty)VALUES(club,current_setting('test.fnb.namespace.menu')::uuid,current_setting('test.fnb.namespace.ingredient')::uuid,1);
END $setup$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',current_setting('test.fnb.namespace.cashier'),true),set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('test.fnb.namespace.cashier'),'role','authenticated','is_anonymous',false,'session_id',current_setting('test.fnb.namespace.session'),'exp',floor(extract(epoch FROM clock_timestamp()))+3600)::text,true);
DO $open_create$
DECLARE club uuid:=current_setting('test.fnb.namespace.club')::uuid;actor uuid:=current_setting('test.fnb.namespace.cashier')::uuid;request text:=gen_random_uuid()::text;r jsonb;again jsonb;order_id uuid;
BEGIN
 r:=public.fnb_open_shift_v2(club,1000,request,actor);ASSERT r->>'status'='ok';PERFORM set_config('test.fnb.namespace.shift',r->>'shift_id',true);
 again:=public.fnb_open_shift_v2(club,1000,request,actor);ASSERT again=r;
 again:=public.fnb_open_shift_v2(club,2000,request,actor);ASSERT again->>'error'='REQUEST_ID_CONFLICT';
 BEGIN PERFORM public.fnb_open_shift_v2(club,1000,gen_random_uuid()::text,current_setting('test.fnb.namespace.foreign')::uuid);RAISE EXCEPTION 'expected actor refusal';EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='FNB_SHIFT_ACTOR_MISMATCH';END;
 r:=public.fnb_create_order(club,'counter',NULL,'TEST quote-print','TEST rollback only',jsonb_build_array(jsonb_build_object('menu_item_id',current_setting('test.fnb.namespace.menu'),'qty',2)),gen_random_uuid()::text,NULL,NULL);
 ASSERT r->>'status'='ok';order_id:=(r->>'order_id')::uuid;PERFORM set_config('test.fnb.namespace.order',order_id::text,true);
 r:=public.fnb_get_payment_quote_v1(order_id);ASSERT r->>'subtotal_vnd'='24000' AND r->>'status'='pending';PERFORM set_config('test.fnb.namespace.old_quote',r->>'quote_hash',true);
END $open_create$;
RESET ROLE;
-- Test a changed price against the captured quote. This is not a concurrency proof.
UPDATE public.fnb_menu_items SET price_vnd=13000 WHERE id=current_setting('test.fnb.namespace.menu')::uuid;
SET LOCAL ROLE authenticated;
DO $collect$
DECLARE order_id uuid:=current_setting('test.fnb.namespace.order')::uuid;r jsonb;q jsonb;again jsonb;
BEGIN
 BEGIN PERFORM public.fnb_mark_quote_paid_v1(order_id,current_setting('test.fnb.namespace.old_quote'));RAISE EXCEPTION 'expected stale quote refusal';EXCEPTION WHEN SQLSTATE 'PT409' THEN ASSERT SQLERRM='FNB_QUOTE_CHANGED';END;
 q:=public.fnb_get_payment_quote_v1(order_id);ASSERT q->>'subtotal_vnd'='26000' AND q->>'status'='pending';
 r:=public.fnb_mark_quote_paid_v1(order_id,q->>'quote_hash');ASSERT r->>'status'='ok' AND r->>'subtotal_vnd'='26000';
 again:=public.fnb_mark_quote_paid_v1(order_id,q->>'quote_hash');ASSERT again->>'idempotent'='true';
END $collect$;
RESET ROLE;
DO $conservation$
DECLARE v_order_id uuid:=current_setting('test.fnb.namespace.order')::uuid;
BEGIN
 ASSERT(SELECT on_hand=8 AND version=1 FROM public.fnb_ingredients WHERE id=current_setting('test.fnb.namespace.ingredient')::uuid);
 ASSERT(SELECT count(*)=1 AND sum(delta)=-2 FROM public.fnb_stock_movements WHERE ref_id=v_order_id AND reason='sale');
 ASSERT(SELECT status='paid' AND subtotal_vnd=26000 AND cogs_vnd=4000 AND paid_at IS NOT NULL FROM public.fnb_orders WHERE id=v_order_id);
 ASSERT(SELECT count(*)=1 FROM floor_private.fnb_shift_order_events_v1 e WHERE e.order_id=v_order_id AND e.kind='sale' AND e.shift_id=current_setting('test.fnb.namespace.shift')::uuid);
END $conservation$;
SET LOCAL ROLE authenticated;
DO $close$
DECLARE actor uuid:=current_setting('test.fnb.namespace.cashier')::uuid;shift_id uuid:=current_setting('test.fnb.namespace.shift')::uuid;request text:=gen_random_uuid()::text;r jsonb;again jsonb;
BEGIN
 r:=public.fnb_get_shift_report(shift_id);ASSERT r->>'sales_vnd'='26000' AND r->>'expected_drawer_vnd'='27000';
 r:=public.fnb_close_shift_v2(shift_id,27000,'TEST exact drawer',request,actor);ASSERT r->>'status'='ok' AND r->>'variance_vnd'='0';
 again:=public.fnb_close_shift_v2(shift_id,27000,'TEST exact drawer',request,actor);ASSERT again=r;
 PERFORM set_config('test.fnb.namespace.frozen_report',public.fnb_get_shift_report(shift_id)::text,true);
END $close$;
-- Owner config -> Cashier print-job from the very same server-paid order.
SELECT set_config('request.jwt.claim.sub',current_setting('test.fnb.namespace.owner'),true);
DO $config$
DECLARE r jsonb;
BEGIN
 r:=public.fnb_save_print_config_v1(current_setting('test.fnb.namespace.club')::uuid,'TEST-namespace-quote',current_setting('test.fnb.namespace.owner')::uuid,0,'[{"number":1,"name":"Khách","destination":"Khách","printer_label":null},{"number":2,"name":"Quầy","destination":"Quầy","printer_label":null},{"number":3,"name":"Bếp","destination":"Bếp","printer_label":null}]');ASSERT r->>'ok'='true';
END $config$;
SELECT set_config('request.jwt.claim.sub',current_setting('test.fnb.namespace.cashier'),true);
DO $print$
DECLARE club uuid:=current_setting('test.fnb.namespace.club')::uuid;actor uuid:=current_setting('test.fnb.namespace.cashier')::uuid;order_id uuid:=current_setting('test.fnb.namespace.order')::uuid;request uuid:=gen_random_uuid();r jsonb;again jsonb;
BEGIN
 r:=public.fnb_create_print_job_v1(club,order_id,'TEST-namespace-quote',actor,request,1,ARRAY[1,2,3],NULL);ASSERT r->>'ok'='true' AND r->'job'->'receipt_snapshot'->>'total'='26000';
 ASSERT r->'job'->'receipt_snapshot'->>'order_id'=order_id::text AND r->'job'->'copy_numbers'='[1,2,3]'::jsonb;
 again:=public.fnb_create_print_job_v1(club,order_id,'TEST-namespace-quote',actor,request,1,ARRAY[1,2,3],NULL);ASSERT again->>'replayed'='true' AND again->'job'->>'id'=r->'job'->>'id';
END $print$;
RESET ROLE;
DO $frozen$
BEGIN
 BEGIN UPDATE public.fnb_cashier_shifts SET note='TEST forbidden edit' WHERE id=current_setting('test.fnb.namespace.shift')::uuid;RAISE EXCEPTION 'expected immutable shift';EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='FNB_SHIFT_IMMUTABLE';END;
 BEGIN UPDATE public.fnb_orders SET subtotal_vnd=1 WHERE id=current_setting('test.fnb.namespace.order')::uuid;RAISE EXCEPTION 'expected immutable paid';EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='FNB_PAID_ORDER_IMMUTABLE';END;
END $frozen$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',current_setting('test.fnb.namespace.foreign'),true);
DO $tenant$
BEGIN
 ASSERT public.fnb_get_shift_report(current_setting('test.fnb.namespace.shift')::uuid)->>'error'='Forbidden';
 ASSERT NOT EXISTS(SELECT 1 FROM public.fnb_cashier_shifts WHERE id=current_setting('test.fnb.namespace.shift')::uuid);
END $tenant$;
SELECT set_config('request.jwt.claim.sub',current_setting('test.fnb.namespace.cashier'),true);
DO $no_open_gap$
DECLARE r jsonb;q jsonb;order_id uuid;
BEGIN
 r:=public.fnb_create_order(current_setting('test.fnb.namespace.club')::uuid,'counter',NULL,'TEST no open shift',NULL,jsonb_build_array(jsonb_build_object('menu_item_id',current_setting('test.fnb.namespace.menu'),'qty',1)),gen_random_uuid()::text,NULL,NULL);ASSERT r->>'status'='ok';order_id:=(r->>'order_id')::uuid;
 q:=public.fnb_get_payment_quote_v1(order_id);r:=public.fnb_mark_quote_paid_v1(order_id,q->>'quote_hash');ASSERT r->>'status'='ok';PERFORM set_config('test.fnb.namespace.gap_order',order_id::text,true);
 ASSERT public.fnb_get_shift_report(current_setting('test.fnb.namespace.shift')::uuid)::text=current_setting('test.fnb.namespace.frozen_report');
END $no_open_gap$;
RESET ROLE;
DO $gap_event$
BEGIN
 ASSERT(SELECT count(*)=1 FROM floor_private.fnb_shift_order_events_v1 WHERE order_id=current_setting('test.fnb.namespace.gap_order')::uuid AND kind='sale' AND shift_id IS NULL);
END $gap_event$;
SELECT 'FNB_SHIFT_NAMESPACE_QUOTE_PRINT_PASS';
