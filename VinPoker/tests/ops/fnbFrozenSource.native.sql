-- Current composed source373/quoted-cash seam. Requires the saved ar browser
-- journey on the marked disposable AA database; this is native rollback proof,
-- not an Auth/browser substitute. Historical 5548 fixture is retained separately.
\set ON_ERROR_STOP on
BEGIN;
SELECT set_config('test.fixture_order', :'fixture_order', true);
DO $guard$ BEGIN
 IF current_database()<>'vinpoker_v08_source373_20261209aa'
 OR current_setting('port')<>'5589'
 OR shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database')<>'vinpoker-owned-v08-source373-integration-20261209'
 OR EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_net')
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='net') THEN
  RAISE EXCEPTION 'marked isolated composed source fixture required';
 END IF;
END $guard$;
DO $case$
DECLARE oid uuid:=current_setting('test.fixture_order')::uuid;club uuid;actor uuid;foreign_actor uuid:='d1034e36-bff4-467a-88de-a0b9858164f9';sid uuid;foreign_sid uuid;
 source_before jsonb;order_before jsonb;receipt_before jsonb;source_report jsonb;general_report jsonb;r jsonb;token text;menu uuid;request_id text:=gen_random_uuid()::text;gate_order uuid;lines jsonb;
BEGIN
 SELECT o.club_id,c.owner_id,to_jsonb(o)INTO STRICT club,actor,order_before FROM public.fnb_orders o JOIN public.clubs c ON c.id=o.club_id WHERE o.id=oid AND o.status='paid'AND o.subtotal_vnd=50000 AND o.cogs_vnd=10000 AND c.bot_enabled=false;
 SELECT to_jsonb(s)INTO STRICT source_before FROM floor_private.fnb_order_source_snapshot_v1 s WHERE s.order_id=oid;
 SELECT result INTO STRICT receipt_before FROM floor_private.fnb_guest_request_receipts_v1 WHERE order_id=oid;
 ASSERT source_before->>'source_kind'='tournament';
 ASSERT EXISTS(SELECT 1 FROM public.table_sessions s WHERE s.game_table_id=(source_before->>'game_table_id')::uuid AND s.closed_at IS NULL AND s.id<>(source_before->>'table_session_id')::uuid),'same physical table must already have a different current session';
 ASSERT NOT(SELECT source_snapshot_enabled FROM public.fnb_settings WHERE club_id=club),'capture must be held before native proof';
 SELECT id INTO STRICT sid FROM auth.sessions WHERE user_id=actor ORDER BY created_at DESC LIMIT 1;
 SELECT id INTO STRICT foreign_sid FROM auth.sessions WHERE user_id=foreign_actor ORDER BY created_at DESC LIMIT 1;
 BEGIN
  UPDATE floor_private.fnb_order_source_snapshot_v1 SET reason='rewritten'WHERE order_id=oid;
  RAISE EXCEPTION 'source update was accepted';
 EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL;END;
 BEGIN
  DELETE FROM floor_private.fnb_order_source_snapshot_v1 WHERE order_id=oid;
  RAISE EXCEPTION 'source delete was accepted';
 EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL;END;
 ASSERT(SELECT to_jsonb(s)=source_before FROM floor_private.fnb_order_source_snapshot_v1 s WHERE s.order_id=oid);
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','session_id',sid)::text,true);
 PERFORM set_config('role','authenticated',true);
 source_report:=public.fnb_get_source_attribution_v1(club,now()-interval '1 day',now()+interval '1 day');
 general_report:=public.fnb_get_report(now()-interval '1 day',now()+interval '1 day',club);
 ASSERT source_report#>>'{totals,revenue}'='50000';ASSERT source_report#>>'{totals,cogs}'='10000';ASSERT source_report#>>'{totals,contribution}'='40000';
 ASSERT source_report#>>'{totals,revenue}'=general_report->>'revenue';ASSERT source_report#>>'{totals,cogs}'=general_report->>'cogs';ASSERT source_report#>>'{totals,contribution}'=general_report->>'grossProfit';
 ASSERT general_report->>'orderCount'='1';ASSERT jsonb_array_length(source_report->'groups')=1;ASSERT source_report#>>'{groups,0,tournament_id}'=source_before->>'tournament_id';
 BEGIN
  UPDATE public.fnb_settings SET source_snapshot_enabled=true WHERE club_id=club;
  RAISE EXCEPTION 'client capture activation was accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 PERFORM set_config('request.jwt.claim.sub',foreign_actor::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',foreign_actor,'role','authenticated','session_id',foreign_sid)::text,true);
 BEGIN
  PERFORM public.fnb_get_source_attribution_v1(club,now()-interval '1 day',now()+interval '1 day');
  RAISE EXCEPTION 'foreign source report was accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 PERFORM set_config('role','none',true);
 SELECT q.token INTO STRICT token FROM public.fnb_table_qr_tokens q WHERE q.club_id=club AND q.table_ref=(source_before->>'game_table_id')::uuid AND q.revoked_at IS NULL ORDER BY q.created_at DESC LIMIT 1;
 SELECT menu_item_id INTO STRICT menu FROM public.fnb_order_items WHERE order_id=oid LIMIT 1;lines:=jsonb_build_array(jsonb_build_object('menu_item_id',menu,'qty',1));
 PERFORM set_config('request.jwt.claim.sub','',true);PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);PERFORM set_config('role','anon',true);
 r:=public.fnb_guest_create_order(token,4::smallint,'TEST rollback capture off',NULL,lines,'cash',request_id);ASSERT r->>'status'='ok',r::text;gate_order:=(r->>'order_id')::uuid;
 PERFORM set_config('role','none',true);ASSERT NOT EXISTS(SELECT 1 FROM floor_private.fnb_order_source_snapshot_v1 WHERE order_id=gate_order);
 UPDATE public.fnb_settings SET source_snapshot_enabled=true WHERE club_id=club;
 PERFORM set_config('role','anon',true);ASSERT public.fnb_guest_create_order(token,4::smallint,'TEST rollback capture off',NULL,lines,'cash',request_id)=(r||jsonb_build_object('idempotent',true)),'retry must preserve original result with documented idempotent marker';
 PERFORM set_config('role','none',true);ASSERT NOT EXISTS(SELECT 1 FROM floor_private.fnb_order_source_snapshot_v1 WHERE order_id=gate_order),'gate OFF order must never acquire later source';
 ASSERT(SELECT result=r FROM floor_private.fnb_guest_request_receipts_v1 WHERE order_id=gate_order),'stored original receipt must remain exact';
 ASSERT(SELECT to_jsonb(o)=order_before FROM public.fnb_orders o WHERE o.id=oid);ASSERT(SELECT to_jsonb(s)=source_before FROM floor_private.fnb_order_source_snapshot_v1 s WHERE s.order_id=oid);ASSERT(SELECT result=receipt_before FROM floor_private.fnb_guest_request_receipts_v1 WHERE order_id=oid);
 RAISE NOTICE 'PASS native immutable update/delete, capture activation deny, foreign deny, report equality under HOLD, gate OFF retry/no-backfill and unchanged original paid order/source/receipt';
END $case$;
ROLLBACK;
