-- Owned TEST G only; existing quote-v2 parent, no production apply.
-- Supply club_id, actor_id, menu_id, ingredient_id. SQL claims are native fixtures.
\set ON_ERROR_STOP on
BEGIN;
DO $$BEGIN IF coalesce((SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()),'')
 <> 'vinpoker-owned-v06-pending-amendment-20261209'THEN RAISE EXCEPTION 'owned_pending_amendment_fixture_required';END IF;END $$;
SELECT set_config('test.amend.club',:'club_id',true),set_config('test.amend.actor',:'actor_id',true),
 set_config('test.amend.menu',:'menu_id',true),set_config('test.amend.ingredient',:'ingredient_id',true),
 set_config('test.amend.other',gen_random_uuid()::text,true),set_config('test.amend.create_id',gen_random_uuid()::text,true),
 set_config('test.amend.request',gen_random_uuid()::text,true),set_config('test.amend.cancel_id',gen_random_uuid()::text,true);
CREATE FUNCTION pg_temp.amend_check(value boolean,label text)RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF value IS DISTINCT FROM true THEN RAISE EXCEPTION 'amendment_test_failed: %',label;END IF;RAISE NOTICE 'AMEND_PASS: %',label;END $$;
INSERT INTO public.fnb_menu_items(id,club_id,name,price_vnd,tracks_inventory)
 VALUES(current_setting('test.amend.other')::uuid,:'club_id','TEST native amendment new item',30000,true);
INSERT INTO public.fnb_recipe_items(club_id,menu_item_id,ingredient_id,qty)
 VALUES(:'club_id',current_setting('test.amend.other')::uuid,:'ingredient_id',1);
SELECT set_config('request.jwt.claim.sub',:'actor_id',true),set_config('request.jwt.claims',
 jsonb_build_object('sub',:'actor_id','role','authenticated','session_id',(SELECT id FROM auth.sessions WHERE user_id=:'actor_id'::uuid ORDER BY created_at DESC LIMIT 1),'exp',extract(epoch FROM clock_timestamp())+600)::text,true);
SET LOCAL ROLE authenticated;
DO $$DECLARE created jsonb;q jsonb;oid uuid;receipt jsonb;BEGIN
 created:=public.fnb_create_order(current_setting('test.amend.club')::uuid,'counter',NULL,'TEST amend original',NULL,
  jsonb_build_array(jsonb_build_object('menu_item_id',current_setting('test.amend.menu'),'qty',2)),current_setting('test.amend.create_id'),NULL,NULL);
 PERFORM pg_temp.amend_check(created->>'status'='ok','original pending order');oid:=(created->>'order_id')::uuid;
 PERFORM set_config('test.amend.order',oid::text,true);
 receipt:=public.fnb_get_create_receipt_v1(current_setting('test.amend.club')::uuid,current_setting('test.amend.create_id'),current_setting('test.amend.actor')::uuid);
 PERFORM pg_temp.amend_check(receipt->>'status'='found'AND(receipt#>>'{intent,lines,0,qty}')::integer=2,'original creation receipt payload');
 PERFORM set_config('test.amend.create_intent',(receipt->'intent')::text,true);
 q:=public.fnb_get_pending_amendment_quote_v1(oid);
 PERFORM pg_temp.amend_check((q->>'amendment_revision')::bigint=0 AND(q#>>'{quote,subtotal_vnd}')::bigint=100000,'editable quote revision0');
 PERFORM set_config('test.amend.original',q::text,true);
 PERFORM set_config('test.amend.original_line',(SELECT id::text FROM public.fnb_order_items WHERE order_id=oid),true);
 PERFORM set_config('test.amend.original_time',(SELECT created_at::text FROM public.fnb_orders WHERE id=oid),true);
END $$;
DO $$DECLARE oid uuid:=current_setting('test.amend.order')::uuid;q jsonb:=current_setting('test.amend.original')::jsonb;r jsonb;lines jsonb;
BEGIN
 lines:=jsonb_build_array(jsonb_build_object('menu_item_id',current_setting('test.amend.menu'),'qty',1),jsonb_build_object('menu_item_id',current_setting('test.amend.other'),'qty',1));
 PERFORM set_config('test.amend.lines',lines::text,true);
 r:=public.fnb_amend_pending_order_v1(oid,current_setting('test.amend.request')::uuid,q#>>'{quote,quote_hash}',0,lines);
 PERFORM pg_temp.amend_check(r->>'status'='applied'AND(r->>'amendment_revision')::bigint=1 AND(r->>'after_subtotal_vnd')::bigint=80000,'first amendment one revision80k');
 PERFORM set_config('test.amend.receipt',r::text,true);
 PERFORM pg_temp.amend_check(public.fnb_amend_pending_order_v1(oid,current_setting('test.amend.request')::uuid,q#>>'{quote,quote_hash}',0,lines)=r,'same request immutable replay');
 PERFORM pg_temp.amend_check(public.fnb_get_pending_amendment_receipt_v1(current_setting('test.amend.club')::uuid,current_setting('test.amend.request')::uuid)=r,'actor receipt read');
 PERFORM pg_temp.amend_check((SELECT created_at::text=current_setting('test.amend.original_time')AND client_request_id=current_setting('test.amend.create_id')AND subtotal_vnd=80000 AND paid_at IS NULL FROM public.fnb_orders WHERE id=oid)
  AND(SELECT count(*)=2 FROM public.fnb_order_items WHERE order_id=oid)
  AND(SELECT qty=1 FROM public.fnb_order_items WHERE id=current_setting('test.amend.original_line')::uuid),'same order/time/create ID and existing line ID');
 r:=public.fnb_get_create_receipt_v1(current_setting('test.amend.club')::uuid,current_setting('test.amend.create_id'),current_setting('test.amend.actor')::uuid);
 PERFORM pg_temp.amend_check(r->'intent'=current_setting('test.amend.create_intent')::jsonb AND(r#>>'{order,subtotal_vnd}')::bigint=80000,'create receipt preserves original intent while returning live amended order');
 PERFORM pg_temp.amend_check(NOT EXISTS(SELECT 1 FROM public.fnb_stock_movements WHERE ref_type='order'AND ref_id=oid)
  AND NOT EXISTS(SELECT 1 FROM public.fnb_order_events WHERE order_id=oid AND action IN('paid','comp_paid'))
  AND(SELECT on_hand=3 FROM public.fnb_ingredients WHERE id=current_setting('test.amend.ingredient')::uuid),'pending edit no money stock or COGS');
 BEGIN PERFORM public.fnb_amend_pending_order_v1(oid,current_setting('test.amend.request')::uuid,q#>>'{quote,quote_hash}',0,
  jsonb_build_array(jsonb_build_object('menu_item_id',current_setting('test.amend.menu'),'qty',3)));RAISE EXCEPTION 'changed_request_accepted';
 EXCEPTION WHEN SQLSTATE 'PT409'THEN IF SQLERRM<>'FNB_AMEND_REQUEST_CONFLICT'THEN RAISE;END IF;END;
 PERFORM pg_temp.amend_check(true,'same request changed intent denied');
 q:=public.fnb_get_pending_amendment_quote_v1(oid);
 r:=public.fnb_amend_pending_order_v1(oid,gen_random_uuid(),q#>>'{quote,quote_hash}',1,
  jsonb_build_array(jsonb_build_object('menu_item_id',current_setting('test.amend.menu'),'qty',2)));
 PERFORM pg_temp.amend_check(r->>'status'='applied'AND(r->>'amendment_revision')::bigint=2,'return quantity to original revision2');
 q:=public.fnb_get_pending_amendment_quote_v1(oid);
 PERFORM pg_temp.amend_check(q#>>'{quote,quote_hash}'=current_setting('test.amend.original')::jsonb#>>'{quote,quote_hash}','ABA quote hash returns to original');
 r:=public.fnb_amend_pending_order_v1(oid,gen_random_uuid(),q#>>'{quote,quote_hash}',0,lines);
 PERFORM pg_temp.amend_check(r->>'status'='rejected'AND r->>'code'='FNB_AMEND_STALE','revision rejects ABA intent');
 r:=public.fnb_cancel_pending_amendment_v1(oid,current_setting('test.amend.cancel_id')::uuid,q#>>'{quote,quote_hash}',2,lines);
 PERFORM pg_temp.amend_check(r->>'status'='cancelled'AND public.fnb_amend_pending_order_v1(oid,current_setting('test.amend.cancel_id')::uuid,q#>>'{quote,quote_hash}',2,lines)=r,'cancel command fence blocks delayed amendment');
 PERFORM pg_temp.amend_check((SELECT count(*)=2 FROM public.fnb_order_events WHERE order_id=oid AND action='pending_amended'),'only two effect audit events');
 r:=public.fnb_mark_quote_paid_v1(oid,q#>>'{quote,quote_hash}');
 PERFORM pg_temp.amend_check(r->>'status'='ok'AND(r->>'subtotal_vnd')::bigint=100000,'normal confirmed payment after edit');
 PERFORM pg_temp.amend_check(public.fnb_get_pending_amendment_receipt_v1(current_setting('test.amend.club')::uuid,current_setting('test.amend.request')::uuid)=current_setting('test.amend.receipt')::jsonb,'old amendment receipt survives payment');
 r:=public.fnb_amend_pending_order_v1(oid,gen_random_uuid(),q#>>'{quote,quote_hash}',2,lines);
 PERFORM pg_temp.amend_check(r->>'status'='rejected'AND r->>'code'='FNB_AMEND_NOT_EDITABLE','paid order cannot be mutated by pending path');
END $$;
RESET ROLE;
DO $$BEGIN
 BEGIN UPDATE floor_private.fnb_pending_amend_receipts_v1 SET outcome='cancelled';RAISE EXCEPTION 'receipt_update_allowed';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'FNB_AMEND_RECEIPT_IMMUTABLE'THEN RAISE;END IF;END;
 BEGIN DELETE FROM floor_private.fnb_pending_amend_receipts_v1;RAISE EXCEPTION 'receipt_delete_allowed';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'FNB_AMEND_RECEIPT_IMMUTABLE'THEN RAISE;END IF;END;
 -- CASCADE also exercises the immutable trigger when a later instruction table
 -- references these receipts; otherwise PostgreSQL rejects at the FK first.
 BEGIN TRUNCATE floor_private.fnb_pending_amend_receipts_v1 CASCADE;RAISE EXCEPTION 'receipt_truncate_allowed';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'FNB_AMEND_RECEIPT_IMMUTABLE'THEN RAISE;END IF;END;
 PERFORM pg_temp.amend_check(true,'receipt UPDATE DELETE TRUNCATE immutable');
END $$;
ROLLBACK;
