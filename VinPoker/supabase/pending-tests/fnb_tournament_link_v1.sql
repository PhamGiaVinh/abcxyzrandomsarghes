-- Isolated TEST only. Requires the session writer and the pending tournament link patch.
BEGIN;
DO $test$
DECLARE
 c uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); tour uuid:=gen_random_uuid();
 tbl uuid; item uuid; sid uuid; tok text:=replace(c::text,'-','');
 lines jsonb; r jsonb; original uuid; req text:=gen_random_uuid()::text;
BEGIN
 INSERT INTO auth.users(id) VALUES(actor);
 INSERT INTO auth.sessions(id,user_id,created_at) VALUES(actor,actor,now());
 INSERT INTO public.clubs(id,owner_id,name,region,status) VALUES(c,actor,'TEST FNB link','TEST','approved');
 INSERT INTO public.fnb_settings(club_id,guest_order_enabled) VALUES(c,true)
 ON CONFLICT(club_id) DO UPDATE SET guest_order_enabled=true;
 SELECT id INTO STRICT tbl FROM public.game_tables WHERE club_id=c AND table_number=42
  AND table_type='tournament' AND operational_status='available' AND status='inactive';
 INSERT INTO public.fnb_table_qr_tokens(club_id,table_ref,token,label,created_by) VALUES(c,tbl,tok,'TEST 42',actor);
 INSERT INTO public.fnb_menu_items(club_id,name,price_vnd,is_active) VALUES(c,'TEST link',30001,true) RETURNING id INTO item;
 lines:=jsonb_build_array(jsonb_build_object('menu_item_id',item,'qty',1));
 SET LOCAL ROLE anon;
 r:=public.fnb_session_guest_create_order(tok,3::smallint,'TEST',null,lines,'cash',gen_random_uuid()::text);
 RESET ROLE;
 IF r->>'status' IS DISTINCT FROM 'ok' OR EXISTS(SELECT FROM floor_private.fnb_order_session_v1 WHERE club_id=c)
 THEN RAISE EXCEPTION 'unexpected session before opening'; END IF;
 INSERT INTO public.tournaments(id,club_id,name,status,live_status,starting_stack,buy_in,start_time)
 VALUES(tour,c,'TEST link','registering','registering',20000,100000,now());
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','session_id',actor,
  'exp',extract(epoch from now())::bigint+500,'is_anonymous',false)::text,true);
 SET LOCAL ROLE authenticated;
 r:=public.floor_open_tournament_table_v3(tour,tbl,'manual',gen_random_uuid());
 RESET ROLE;
 IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'floor open failed'; END IF;
 SELECT id INTO STRICT sid FROM public.table_sessions WHERE club_id=c AND tournament_id=tour AND game_table_id=tbl AND closed_at IS NULL;
 PERFORM set_config('request.jwt.claims','{}',true);
 SET LOCAL ROLE anon;
 r:=public.fnb_session_guest_create_order(tok,3::smallint,'TEST',null,lines,'cash',req);
 original:=(r->>'order_id')::uuid;
 r:=public.fnb_session_guest_create_order(tok,3::smallint,'TEST',null,lines,'cash',req);
 RESET ROLE;
 IF original IS NULL OR (r->>'order_id')::uuid IS DISTINCT FROM original
 OR (SELECT count(*) FROM floor_private.fnb_order_session_v1 WHERE club_id=c)<>1
 OR NOT EXISTS(SELECT FROM floor_private.fnb_order_session_v1 WHERE club_id=c AND order_id=original
 AND receipt->>'table_id'=tbl::text AND receipt->>'session_id'=sid::text AND receipt->>'tournament_id'=tour::text)
 THEN RAISE EXCEPTION 'session link or retry mismatch'; END IF;
END $test$;
ROLLBACK;
