\set ON_ERROR_STOP on
BEGIN;
DO $guard$ BEGIN
 IF current_database()<>'vinpoker_fnb_attribution_20261201'
 OR current_setting('data_directory')<>'/tmp/vinpoker-l02-closed-20261126.eX6eAP'
 OR current_setting('port')<>'5548' OR EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_net') THEN
  RAISE EXCEPTION 'isolated frozen FNB source fixture required';
 END IF;
 ASSERT to_regprocedure('public.fnb_get_source_attribution_v1(uuid,timestamptz,timestamptz)') IS NOT NULL,
  'frozen-source caller-bound public seam is missing';
END $guard$;
DO $case$
DECLARE actor uuid:=gen_random_uuid();outsider uuid:=gen_random_uuid();peer uuid:=gen_random_uuid();club uuid:=gen_random_uuid();other_club uuid:=gen_random_uuid();
 tour uuid;second_tour uuid;game uuid;other_game uuid;menu uuid;ingredient uuid;order_id uuid;refunded uuid;gate_off_order uuid;
 r jsonb;report jsonb;baseline jsonb;group_row jsonb;lines jsonb;amount integer;req text;source_before jsonb;first_tt uuid;first_session uuid;
 guest_token text;guest_order uuid;guest_actor uuid;
BEGIN
 INSERT INTO auth.users(id)VALUES(actor),(outsider),(peer);
 INSERT INTO public.clubs(id,owner_id,name,region,status)VALUES(club,actor,'Attribution X TEST','TEST','approved'),
  (other_club,peer,'Attribution Y TEST','TEST','approved');
 INSERT INTO public.club_dealer_controls(club_id,user_id)VALUES(club,actor);
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 PERFORM set_config('role','authenticated',true);
 r:=public.create_tournament_with_levels_v1(club,jsonb_build_object('name','Source Tour1 TEST',
  'start_time',now()+interval '1 hour','buy_in',80000,'rake_amount',20000,'service_fee_amount',0,
  'starting_stack',20000,'game_type','nlh','minutes_per_level',20,'late_reg_close_level',6),
  '[{"level_number":1,"small_blind":100,"big_blind":200,"ante":0,"duration_minutes":20,"is_break":false}]',gen_random_uuid(),actor);
 ASSERT r->>'ok'='true',r::text;tour:=(r->>'tournament_id')::uuid;
 r:=public.create_tournament_with_levels_v1(club,jsonb_build_object('name','Source Tour2 TEST',
  'start_time',now()+interval '2 hours','buy_in',80000,'rake_amount',20000,'service_fee_amount',0,
  'starting_stack',20000,'game_type','nlh','minutes_per_level',20,'late_reg_close_level',6),
  '[{"level_number":1,"small_blind":100,"big_blind":200,"ante":0,"duration_minutes":20,"is_break":false}]',gen_random_uuid(),actor);
 ASSERT r->>'ok'='true',r::text;second_tour:=(r->>'tournament_id')::uuid;
 PERFORM set_config('role','none',true);
 SELECT id INTO game FROM public.game_tables WHERE club_id=club ORDER BY table_number LIMIT 1;
 SELECT id INTO other_game FROM public.game_tables WHERE club_id=club AND id<>game ORDER BY table_number LIMIT 1;
 PERFORM set_config('role','authenticated',true);
 r:=public.floor_open_tournament_table_v3(tour,game,'manual',gen_random_uuid());ASSERT r->>'ok'='true',r::text;
 first_tt:=(r->>'tournament_table_id')::uuid;first_session:=(r->>'table_session_id')::uuid;
 r:=public.floor_open_tournament_table_v3(second_tour,other_game,'manual',gen_random_uuid());ASSERT r->>'ok'='true',r::text;
 r:=public.fnb_update_settings(p_club_id=>club,p_fnb_in_club_net=>true,p_restock_on_shipped_cancel=>true);ASSERT NOT(r?'error'),r::text;
 BEGIN
  UPDATE public.fnb_settings SET source_snapshot_enabled=true WHERE club_id=club;
  RAISE EXCEPTION 'client must not activate capture';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 PERFORM set_config('role','none',true);
 ASSERT(SELECT NOT source_snapshot_enabled FROM public.fnb_settings WHERE club_id=club);
 UPDATE public.fnb_settings SET source_snapshot_enabled=true WHERE club_id IN(club,other_club);
 PERFORM set_config('role','authenticated',true);
 r:=public.fnb_open_shift_v2(club,0,gen_random_uuid()::text,actor);ASSERT NOT(r?'error'),r::text;
 FOREACH amount IN ARRAY ARRAY[100000,50000,80000,20000] LOOP
  r:=public.fnb_upsert_menu_item(p_club_id=>club,p_name=>'Source TEST '||amount,p_price_vnd=>amount,p_tracks_inventory=>false);
  ASSERT NOT(r?'error'),r::text;menu:=(r->>'id')::uuid;lines:=jsonb_build_array(jsonb_build_object('menu_item_id',menu,'qty',1));
  req:=gen_random_uuid()::text;
  IF amount=100000 THEN
   -- QR guests use their token capability, including a signed-in non-staff guest.
   r:=public.fnb_update_settings(p_club_id=>club,p_guest_order_enabled=>true);ASSERT NOT(r?'error'),'guest setting failed';
   r:=public.fnb_issue_table_qr_token(club,game,'Source TEST');ASSERT r->>'status'='ok','TEST QR issue failed';
   guest_token:=r->>'token';
   FOREACH guest_actor IN ARRAY ARRAY[NULL::uuid,outsider] LOOP
    PERFORM set_config('role','none',true);
    PERFORM set_config('request.jwt.claim.sub',coalesce(guest_actor::text,''),true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',guest_actor,'role',CASE WHEN guest_actor IS NULL THEN 'anon' ELSE 'authenticated' END)::text,true);
    PERFORM set_config('role',CASE WHEN guest_actor IS NULL THEN 'anon' ELSE 'authenticated' END,true);
    r:=public.fnb_guest_create_order(guest_token,1::smallint,'TEST guest',NULL,lines,'cash',gen_random_uuid()::text);
    ASSERT r->>'status'='ok','QR guest create failed';guest_order:=(r->>'order_id')::uuid;
    PERFORM set_config('role','none',true);
    ASSERT(SELECT s.tournament_id=tour AND s.table_session_id=first_session FROM floor_private.fnb_order_source_snapshot_v1 s WHERE s.order_id=guest_order);
    ASSERT(SELECT o.created_by IS NULL AND o.qr_token_id IS NOT NULL FROM public.fnb_orders o WHERE o.id=guest_order);
    PERFORM set_config('request.jwt.claim.sub',actor::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
    PERFORM set_config('role','authenticated',true);
    r:=public.fnb_cancel_order(guest_order,'TEST unpaid QR order');ASSERT NOT(r?'error'),r::text;
   END LOOP;
   -- The legacy comp API has no canonical UUID parameters: never guess a tour
   -- from its human table label, even when it matches a real open table.
   r:=public.fnb_create_comp_order(club,'counter','Bàn 1',NULL,NULL,lines,'TEST gift',gen_random_uuid()::text);
   ASSERT NOT(r?'error'),r::text;guest_order:=(r->>'order_id')::uuid;
   PERFORM set_config('role','none',true);
   ASSERT(SELECT s.source_kind='unallocated' AND s.tournament_id IS NULL FROM floor_private.fnb_order_source_snapshot_v1 s WHERE s.order_id=guest_order);
   PERFORM set_config('role','authenticated',true);
   PERFORM set_config('role','none',true);
   UPDATE public.fnb_settings SET source_snapshot_enabled=false WHERE club_id=club;
   PERFORM set_config('role','authenticated',true);
   r:=public.fnb_create_order(club,'counter',NULL,NULL,NULL,lines,gen_random_uuid()::text,game,NULL);
   ASSERT NOT(r?'error'),r::text;gate_off_order:=(r->>'order_id')::uuid;
   PERFORM set_config('role','none',true);
   ASSERT NOT EXISTS(SELECT 1 FROM floor_private.fnb_order_source_snapshot_v1 s WHERE s.order_id=gate_off_order);
   UPDATE public.fnb_settings SET source_snapshot_enabled=true WHERE club_id=club;
   PERFORM set_config('role','authenticated',true);
   r:=public.fnb_cancel_order(gate_off_order,'TEST unpaid gate OFF order');ASSERT NOT(r?'error'),r::text;
  END IF;
  r:=public.fnb_create_order(club,'counter',NULL,NULL,NULL,lines,req,
   CASE WHEN amount=80000 THEN other_game WHEN amount=20000 THEN NULL ELSE game END,NULL);
  ASSERT NOT(r?'error'),r::text;order_id:=(r->>'order_id')::uuid;
  ASSERT(public.fnb_create_order(club,'counter',NULL,NULL,NULL,lines,req,
   CASE WHEN amount=80000 THEN other_game WHEN amount=20000 THEN NULL ELSE game END,NULL)->>'order_id')=order_id::text;
  IF amount=50000 THEN refunded:=order_id;END IF;
  IF amount<>50000 THEN r:=public.fnb_mark_paid(order_id,gen_random_uuid()::text);ASSERT NOT(r?'error'),r::text;END IF;
 END LOOP;
 -- Pending50k order was created under Tour1. Close and reuse its physical
 -- table for Tour2 BEFORE paying; captured source must remain Tour1 under HOLD.
 r:=public.close_tournament_table_v3(first_tt,1,gen_random_uuid());ASSERT r->>'ok'='true',r::text;
 r:=public.floor_open_tournament_table_v3(second_tour,game,'manual',gen_random_uuid());ASSERT r->>'ok'='true',r::text;
 ASSERT r->>'table_session_id'<>first_session::text,r::text;
 PERFORM set_config('role','none',true);
 UPDATE public.fnb_settings SET source_snapshot_enabled=false WHERE club_id=club;
 ASSERT(SELECT s.tournament_id=tour AND s.table_session_id=first_session FROM floor_private.fnb_order_source_snapshot_v1 s WHERE s.order_id=refunded);
 PERFORM set_config('role','authenticated',true);
 r:=public.fnb_mark_paid(refunded,gen_random_uuid()::text);ASSERT NOT(r?'error'),r::text;
 r:=public.fnb_cancel_order(refunded,'TEST full refund of original50k order');ASSERT NOT(r?'error'),r::text;
 report:=public.fnb_get_source_attribution_v1(club,now()-interval '1 day',now()+interval '1 day');
 baseline:=public.fnb_get_report(now()-interval '1 day',now()+interval '1 day',club);
 ASSERT report#>>'{totals,revenue}'='200000',report::text;
 ASSERT report#>>'{totals,revenue}'=baseline->>'revenue',report::text;
 ASSERT EXISTS(SELECT 1 FROM jsonb_array_elements(report->'groups')g WHERE g->>'tournament_id'=tour::text AND g->>'revenue'='100000'),report::text;
 ASSERT EXISTS(SELECT 1 FROM jsonb_array_elements(report->'groups')g WHERE g->>'tournament_id'=second_tour::text AND g->>'revenue'='80000'),report::text;
 ASSERT EXISTS(SELECT 1 FROM jsonb_array_elements(report->'groups')g WHERE g->>'source_kind'='unallocated' AND g->>'revenue'='20000'),report::text;
 PERFORM set_config('request.jwt.claim.sub',peer::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',peer,'role','authenticated')::text,true);
 r:=public.fnb_update_settings(p_club_id=>other_club,p_fnb_in_club_net=>true,p_restock_on_shipped_cancel=>true);ASSERT NOT(r?'error'),r::text;
 PERFORM set_config('role','none',true);UPDATE public.fnb_settings SET source_snapshot_enabled=true WHERE club_id=other_club;
 PERFORM set_config('role','authenticated',true);
 r:=public.fnb_open_shift_v2(other_club,0,gen_random_uuid()::text,peer);ASSERT NOT(r?'error'),r::text;
 r:=public.fnb_upsert_menu_item(p_club_id=>other_club,p_name=>'Y70 TEST',p_price_vnd=>70000,p_tracks_inventory=>false);
 menu:=(r->>'id')::uuid;r:=public.fnb_create_order(other_club,'counter',NULL,NULL,NULL,
  jsonb_build_array(jsonb_build_object('menu_item_id',menu,'qty',1)),gen_random_uuid()::text,NULL,NULL);
 ASSERT NOT(r?'error'),r::text;r:=public.fnb_mark_paid((r->>'order_id')::uuid,gen_random_uuid()::text);ASSERT NOT(r?'error'),r::text;
 report:=public.fnb_get_source_attribution_v1(other_club,now()-interval '1 day',now()+interval '1 day');
 ASSERT report#>>'{totals,revenue}'='70000',report::text;
 PERFORM set_config('role','none',true);
 ASSERT(SELECT count(*)=8 FROM floor_private.fnb_order_source_snapshot_v1 WHERE club_id IN(club,other_club));
 SELECT to_jsonb(s) INTO source_before FROM floor_private.fnb_order_source_snapshot_v1 s WHERE s.order_id=refunded;
 BEGIN
  UPDATE floor_private.fnb_order_source_snapshot_v1 s SET reason='rewritten' WHERE s.order_id=refunded;
  RAISE EXCEPTION 'source snapshot must be immutable';
 EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL;END;
 ASSERT(SELECT to_jsonb(s)=source_before FROM floor_private.fnb_order_source_snapshot_v1 s WHERE s.order_id=refunded);
 ASSERT NOT EXISTS(SELECT 1 FROM floor_private.fnb_order_source_snapshot_v1 s WHERE s.order_id=gate_off_order);
 -- Accountant access follows the current grant, without becoming a writer.
 INSERT INTO public.club_accountants(club_id,user_id,granted_by)VALUES(club,outsider,actor);
 PERFORM set_config('request.jwt.claim.sub',outsider::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',outsider,'role','authenticated')::text,true);
 PERFORM set_config('role','authenticated',true);
 report:=public.fnb_get_source_attribution_v1(club,now()-interval '1 day',now()+interval '1 day');
 ASSERT report#>>'{totals,revenue}'='200000',report::text;
 PERFORM set_config('role','none',true);
 DELETE FROM public.club_accountants WHERE club_id=club AND user_id=outsider;
 PERFORM set_config('role','authenticated',true);
 BEGIN
  PERFORM public.fnb_get_source_attribution_v1(club,now()-interval '1 day',now()+interval '1 day');
  RAISE EXCEPTION 'foreign club reader must be denied';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $case$;
SELECT 'FNB_FROZEN_SOURCE_X200K_Y70K_NATIVE_PASS';
ROLLBACK;
