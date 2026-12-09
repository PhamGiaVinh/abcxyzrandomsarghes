-- Owned TEST N only. Real guest bank contract; native SQL claims, not genuine Auth.
-- Supply club_id, actor_id, token_id. All fixture writes and effects roll back.
\set ON_ERROR_STOP on
BEGIN;
DO $$BEGIN IF coalesce((SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()),'')
 <>'vinpoker-owned-v06-bank-amendment-20261209'THEN RAISE EXCEPTION 'owned_bank_amendment_fixture_required';END IF;END $$;
SELECT set_config('test.bank.club',:'club_id',true),set_config('test.bank.actor',:'actor_id',true),set_config('test.bank.token_id',:'token_id',true);
CREATE FUNCTION pg_temp.bank_check(value boolean,label text)RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF value IS DISTINCT FROM true THEN RAISE EXCEPTION 'bank_amendment_test_failed: %',label;END IF;RAISE NOTICE 'BANK_AMEND_PASS: %',label;END $$;
DO $$DECLARE ingredient uuid:=gen_random_uuid();old_menu uuid:=gen_random_uuid();new_menu uuid:=gen_random_uuid();created jsonb;tok text;claims jsonb;BEGIN
 PERFORM set_config('test.bank.ingredient',ingredient::text,true);PERFORM set_config('test.bank.old_menu',old_menu::text,true);PERFORM set_config('test.bank.new_menu',new_menu::text,true);
 PERFORM set_config('test.bank.request',gen_random_uuid()::text,true);PERFORM set_config('test.bank.create_request',gen_random_uuid()::text,true);
 INSERT INTO public.fnb_ingredients(id,club_id,name,stock_unit,on_hand,avg_unit_cost)VALUES(ingredient,current_setting('test.bank.club')::uuid,'TEST bank amendment ingredient','unit',10,10000);
 INSERT INTO public.fnb_menu_items(id,club_id,name,price_vnd,tracks_inventory)VALUES(old_menu,current_setting('test.bank.club')::uuid,'TEST promised50k',50000,true),(new_menu,current_setting('test.bank.club')::uuid,'TEST added30k',30000,true);
 INSERT INTO public.fnb_recipe_items(club_id,menu_item_id,ingredient_id,qty)VALUES(current_setting('test.bank.club')::uuid,old_menu,ingredient,1),(current_setting('test.bank.club')::uuid,new_menu,ingredient,1);
 SELECT token INTO STRICT tok FROM public.fnb_table_qr_tokens WHERE id=current_setting('test.bank.token_id')::uuid AND club_id=current_setting('test.bank.club')::uuid;
 created:=public.fnb_guest_create_order(tok,1::smallint,'TEST native bank amendment',NULL,jsonb_build_array(jsonb_build_object('menu_item_id',old_menu,'qty',1)),'bank_transfer',current_setting('test.bank.create_request'));
 PERFORM pg_temp.bank_check(created->>'status'='ok'AND(created->>'subtotal_vnd')::bigint=50000,'original bank50k');PERFORM set_config('test.bank.order',created->>'order_id',true);
 PERFORM set_config('test.bank.original_receipt',created::text,true);PERFORM set_config('test.bank.original_line',(SELECT id::text FROM public.fnb_order_items WHERE order_id=(created->>'order_id')::uuid),true);
 PERFORM set_config('test.bank.original_time',(SELECT created_at::text FROM public.fnb_orders WHERE id=(created->>'order_id')::uuid),true);
 UPDATE public.fnb_menu_items SET price_vnd=70000 WHERE id=old_menu;
 claims:=jsonb_build_object('sub',current_setting('test.bank.actor'),'role','authenticated','session_id',(SELECT id FROM auth.sessions WHERE user_id=current_setting('test.bank.actor')::uuid ORDER BY created_at DESC LIMIT 1),'exp',extract(epoch FROM clock_timestamp())+600);
 PERFORM set_config('test.bank.auth_claims',claims::text,true);PERFORM set_config('request.jwt.claim.sub',current_setting('test.bank.actor'),true);PERFORM set_config('request.jwt.claims',claims::text,true);
 PERFORM set_config('test.bank.lines',jsonb_build_array(jsonb_build_object('menu_item_id',old_menu,'qty',1),jsonb_build_object('menu_item_id',new_menu,'qty',1))::text,true);
END $$;
CREATE FUNCTION pg_temp.bank_preview_error(lines jsonb,expected_state text,expected_message text,label text)RETURNS void LANGUAGE plpgsql AS $$
DECLARE caught boolean:=false;BEGIN
 BEGIN PERFORM public.fnb_get_pending_bank_amendment_preview_v1(current_setting('test.bank.order')::uuid,lines);
 EXCEPTION WHEN OTHERS THEN
  IF SQLSTATE IS DISTINCT FROM expected_state OR SQLERRM IS DISTINCT FROM expected_message THEN RAISE;END IF;caught:=true;
 END;
 PERFORM pg_temp.bank_check(caught,label);
END $$;
SET LOCAL ROLE authenticated;
DO $$DECLARE line jsonb:=jsonb_build_object('menu_item_id',current_setting('test.bank.old_menu'),'qty',1);BEGIN
 PERFORM pg_temp.bank_preview_error('[]','22023','FNB_AMEND_INPUT_INVALID','empty proposal denied');
 PERFORM pg_temp.bank_preview_error(jsonb_build_array(line,line),'22023','FNB_AMEND_INPUT_INVALID','duplicate SKU denied');
 PERFORM pg_temp.bank_preview_error(jsonb_build_array(line||'{"qty":0}'),'22023','FNB_AMEND_INPUT_INVALID','zero quantity denied');
 PERFORM pg_temp.bank_preview_error(jsonb_build_array(line||'{"qty":1.5}'),'22023','FNB_AMEND_INPUT_INVALID','fractional quantity denied');
 PERFORM pg_temp.bank_preview_error(jsonb_build_array(line||'{"qty":"2"}'),'22023','FNB_AMEND_INPUT_INVALID','string quantity denied');
 PERFORM pg_temp.bank_preview_error(jsonb_build_array(line||'{"qty":2147483648}'),'22023','FNB_AMEND_INPUT_INVALID','quantity above int range denied');
 PERFORM pg_temp.bank_preview_error(jsonb_build_array(line||'{"extra":true}'),'22023','FNB_AMEND_INPUT_INVALID','extra intent field denied');
 PERFORM pg_temp.bank_preview_error(jsonb_build_array(line||jsonb_build_object('menu_item_id',gen_random_uuid())),'PT409','FNB_AMEND_MENU_UNAVAILABLE','unknown SKU denied');
END $$;
RESET ROLE;
DO $$DECLARE oid uuid:=current_setting('test.bank.order')::uuid;lines jsonb:=current_setting('test.bank.lines')::jsonb;BEGIN
 -- Inconsistent imported markers must never turn a historical payment into
 -- an editable pending order. Each deliberately injected marker rolls back.
 BEGIN
  INSERT INTO floor_private.fnb_paid_line_snapshot_v1(line_id,order_id,club_id,qty,unit_cost,ingredients)
  VALUES(current_setting('test.bank.original_line')::uuid,oid,current_setting('test.bank.club')::uuid,1,10000,'[]');
  PERFORM pg_temp.bank_preview_error(lines,'PT409','FNB_AMEND_NOT_EDITABLE','paid snapshot blocks edit despite pending status');
  RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='rollback_owned_marker';
 EXCEPTION WHEN SQLSTATE 'P0002'THEN IF SQLERRM<>'rollback_owned_marker'THEN RAISE;END IF;END;
 BEGIN
  INSERT INTO public.fnb_order_events(order_id,club_id,action)VALUES(oid,current_setting('test.bank.club')::uuid,'paid');
  PERFORM pg_temp.bank_preview_error(lines,'PT409','FNB_AMEND_NOT_EDITABLE','paid audit blocks edit despite pending status');
  RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='rollback_owned_marker';
 EXCEPTION WHEN SQLSTATE 'P0002'THEN IF SQLERRM<>'rollback_owned_marker'THEN RAISE;END IF;END;
END $$;
DO $$DECLARE oid uuid:=current_setting('test.bank.order')::uuid;p jsonb;r jsonb;lines jsonb:=current_setting('test.bank.lines')::jsonb;BEGIN
 p:=public.fnb_get_pending_bank_amendment_preview_v1(oid,lines);
 UPDATE public.fnb_menu_items SET price_vnd=31000 WHERE id=current_setting('test.bank.new_menu')::uuid;
 r:=public.fnb_amend_pending_order_v1(oid,gen_random_uuid(),p->>'quote_hash',0,lines);
 PERFORM pg_temp.bank_check(r->>'status'='rejected'AND r->>'code'='FNB_AMEND_STALE','new SKU price drift rejects old proposal');
 UPDATE public.fnb_menu_items SET price_vnd=30000,name='TEST changed new name' WHERE id=current_setting('test.bank.new_menu')::uuid;
 r:=public.fnb_amend_pending_order_v1(oid,gen_random_uuid(),p->>'quote_hash',0,lines);
 PERFORM pg_temp.bank_check(r->>'status'='rejected'AND r->>'code'='FNB_AMEND_STALE','new SKU name drift rejects old proposal');
 UPDATE public.fnb_menu_items SET name='TEST added30k',is_active=false WHERE id=current_setting('test.bank.new_menu')::uuid;
 PERFORM pg_temp.bank_preview_error(lines,'PT409','FNB_AMEND_MENU_UNAVAILABLE','inactive SKU proposal denied');
 UPDATE public.fnb_menu_items SET is_active=true,price_vnd=9007199254740991 WHERE id=current_setting('test.bank.new_menu')::uuid;
 PERFORM pg_temp.bank_preview_error(jsonb_build_array(jsonb_build_object('menu_item_id',current_setting('test.bank.new_menu'),'qty',2)),'22003','FNB_AMEND_AMOUNT_INVALID','unsafe total denied');
 UPDATE public.fnb_menu_items SET price_vnd=30000 WHERE id=current_setting('test.bank.new_menu')::uuid;
 lines:=jsonb_build_array(jsonb_build_object('menu_item_id',current_setting('test.bank.old_menu'),'qty',1));
 p:=public.fnb_get_pending_bank_amendment_preview_v1(oid,lines);
 r:=public.fnb_amend_pending_order_v1(oid,gen_random_uuid(),p->>'quote_hash',0,lines);
 PERFORM pg_temp.bank_check(r->>'status'='rejected'AND r->>'code'='FNB_AMEND_NO_CHANGE','no change creates no effect revision');
 PERFORM pg_temp.bank_check((SELECT subtotal_vnd=50000 FROM public.fnb_orders WHERE id=oid)
 AND NOT EXISTS(SELECT 1 FROM public.fnb_order_events WHERE order_id=oid AND action='pending_amended')
 AND NOT EXISTS(SELECT 1 FROM floor_private.fnb_bank_amendment_instructions_v1 WHERE order_id=oid),'rejected proposals leave original order and instruction state');
END $$;
SET LOCAL ROLE authenticated;
DO $$DECLARE oid uuid:=current_setting('test.bank.order')::uuid;p jsonb;r jsonb;guest jsonb;tok text;BEGIN
 p:=public.fnb_get_pending_bank_amendment_preview_v1(oid,current_setting('test.bank.lines')::jsonb);
 PERFORM pg_temp.bank_check((p->>'before_subtotal_vnd')::bigint=50000 AND(p->>'after_subtotal_vnd')::bigint=80000 AND(p->>'amendment_revision')::bigint=0,'server proposal preserves promised50k plus new30k despite live70k');
 PERFORM set_config('test.bank.proposal',p::text,true);
 PERFORM pg_temp.bank_check((SELECT subtotal_vnd=50000 AND paid_at IS NULL FROM public.fnb_orders WHERE id=oid)AND NOT EXISTS(SELECT 1 FROM public.fnb_order_events WHERE order_id=oid AND action='pending_amended'),'preview writes no order or audit');
 r:=public.fnb_amend_pending_order_v1(oid,current_setting('test.bank.request')::uuid,p->>'quote_hash',0,current_setting('test.bank.lines')::jsonb);
 PERFORM pg_temp.bank_check(r->>'status'='applied'AND(r->>'after_subtotal_vnd')::bigint=80000 AND(r->>'amendment_revision')::bigint=1,'same bank order amended80k once');PERFORM set_config('test.bank.receipt',r::text,true);
 PERFORM pg_temp.bank_check(public.fnb_amend_pending_order_v1(oid,current_setting('test.bank.request')::uuid,p->>'quote_hash',0,current_setting('test.bank.lines')::jsonb)=r,'same command replay identical');
 PERFORM pg_temp.bank_check(public.fnb_get_pending_amendment_receipt_v1(current_setting('test.bank.club')::uuid,current_setting('test.bank.request')::uuid)=r,'current actor receipt GET');
 PERFORM pg_temp.bank_check((SELECT created_at::text=current_setting('test.bank.original_time')AND client_request_id=current_setting('test.bank.create_request')AND subtotal_vnd=80000 AND payment_method='bank_transfer'AND paid_at IS NULL AND cogs_vnd=0 FROM public.fnb_orders WHERE id=oid)
 AND(SELECT qty=1 AND unit_price_snapshot=50000 FROM public.fnb_order_items WHERE id=current_setting('test.bank.original_line')::uuid),'original order/time/request/retained line and promised price');
 r:=public.fnb_amend_pending_order_v1(oid,gen_random_uuid(),p->>'quote_hash',0,current_setting('test.bank.lines')::jsonb);
 PERFORM pg_temp.bank_check(r->>'status'='rejected'AND r->>'code'='FNB_AMEND_STALE','old proposal/revision terminal rejection');
END $$;
RESET ROLE;
DO $$DECLARE oid uuid:=current_setting('test.bank.order')::uuid;tok text;g jsonb;original jsonb:=current_setting('test.bank.original_receipt')::jsonb;evt uuid:=gen_random_uuid();BEGIN
 SELECT token INTO STRICT tok FROM public.fnb_table_qr_tokens WHERE id=current_setting('test.bank.token_id')::uuid;
 g:=public.fnb_guest_order_status(tok,oid);
 PERFORM pg_temp.bank_check(g->>'bank_source'='snapshot'AND(g#>>'{order,subtotal_vnd}')::bigint=80000 AND(g#>>'{order,amendment_revision}')::bigint=1 AND jsonb_array_length(g#>'{order,items}')=2,'guest receives current80k instruction/items/revision');
 PERFORM pg_temp.bank_check(g->'bank'=original->'bank'AND g#>>'{order,reference_code}'=original->>'reference_code','bank destination and original reference retained');
 PERFORM pg_temp.bank_check((SELECT result=original FROM floor_private.fnb_guest_request_receipts_v1 WHERE order_id=oid),'original50k receipt unchanged');
 PERFORM pg_temp.bank_check((SELECT count(*)=1 FROM floor_private.fnb_bank_amendment_instructions_v1 WHERE order_id=oid AND amendment_revision=1 AND subtotal_vnd=80000),'one immutable instruction revision linked to applied receipt');
 PERFORM pg_temp.bank_check((SELECT count(*)=1 FROM public.fnb_order_events WHERE order_id=oid AND action='pending_amended')AND NOT EXISTS(SELECT 1 FROM public.fnb_stock_movements WHERE ref_type='order'AND ref_id=oid)
 AND(SELECT on_hand=10 FROM public.fnb_ingredients WHERE id=current_setting('test.bank.ingredient')::uuid),'amendment no money stock or COGS');
 INSERT INTO public.bank_transactions(id,provider_txn_id,account_number,club_id,amount,transfer_type,content,occurred_at,api_verified_at,api_verified_source,raw_payload)
 VALUES(evt,'TEST-bank-amend-'||evt::text,original#>>'{bank,account_number}',current_setting('test.bank.club')::uuid,80000,'in',original->>'reference_code',clock_timestamp(),clock_timestamp(),'TEST_NATIVE_FIXTURE','{"test":true}');
 PERFORM set_config('test.bank.event',evt::text,true);
END $$;
SET LOCAL ROLE service_role;
DO $$DECLARE r jsonb;BEGIN
 r:=public.settle_bank_transaction(current_setting('test.bank.event')::uuid,true);
 PERFORM pg_temp.bank_check(r->>'outcome'='auto_confirmed','current80k bank event confirms same amended order');
 r:=public.settle_bank_transaction(current_setting('test.bank.event')::uuid,true);
 PERFORM pg_temp.bank_check((r->>'already_settled')::boolean,'same bank event retry idempotent');
END $$;
RESET ROLE;
DO $$DECLARE oid uuid:=current_setting('test.bank.order')::uuid;BEGIN
 PERFORM pg_temp.bank_check((SELECT status='paid'AND subtotal_vnd=80000 AND cogs_vnd=20000 FROM public.fnb_orders WHERE id=oid)
 AND(SELECT on_hand=8 FROM public.fnb_ingredients WHERE id=current_setting('test.bank.ingredient')::uuid)
 AND(SELECT count(*)=1 FROM public.payment_settlements WHERE bank_transaction_id=current_setting('test.bank.event')::uuid)
 AND(SELECT count(*)=1 FROM public.fnb_order_events WHERE order_id=oid AND action='paid'),'one sale/settlement80k,20kCOGS,stock10→8');
 BEGIN UPDATE floor_private.fnb_bank_amendment_instructions_v1 SET subtotal_vnd=1 WHERE order_id=oid;RAISE EXCEPTION 'bank_instruction_update_allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN DELETE FROM floor_private.fnb_bank_amendment_instructions_v1 WHERE order_id=oid;RAISE EXCEPTION 'bank_instruction_delete_allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN TRUNCATE floor_private.fnb_bank_amendment_instructions_v1;RAISE EXCEPTION 'bank_instruction_truncate_allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 PERFORM pg_temp.bank_check(true,'instruction UPDATE DELETE TRUNCATE immutable');
END $$;
SET LOCAL ROLE authenticated;
DO $$DECLARE oid uuid:=current_setting('test.bank.order')::uuid;p jsonb:=current_setting('test.bank.proposal')::jsonb;r jsonb;BEGIN
 PERFORM pg_temp.bank_check(public.fnb_get_pending_amendment_receipt_v1(current_setting('test.bank.club')::uuid,current_setting('test.bank.request')::uuid)=current_setting('test.bank.receipt')::jsonb,'immutable edit receipt survives bank payment');
 r:=public.fnb_amend_pending_order_v1(oid,gen_random_uuid(),p->>'quote_hash',1,current_setting('test.bank.lines')::jsonb);
 PERFORM pg_temp.bank_check(r->>'status'='rejected'AND r->>'code'='FNB_AMEND_NOT_EDITABLE','paid bank order rejects new edit');
END $$;
ROLLBACK;
