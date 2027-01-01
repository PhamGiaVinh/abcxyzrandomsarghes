BEGIN;
DO $$ BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
 OR EXISTS(SELECT FROM pg_extension WHERE extname='pg_net')
 OR EXISTS(SELECT FROM public.clubs) THEN RAISE EXCEPTION 'empty local archive required'; END IF;
END $$;
-- Empty local Vault exercises the missing notification configuration path.
CREATE SCHEMA vault;
CREATE VIEW vault.decrypted_secrets AS SELECT NULL::text AS name,NULL::text AS decrypted_secret WHERE false;
CREATE SCHEMA IF NOT EXISTS net;
CREATE FUNCTION net.http_post(url text,body jsonb DEFAULT '{}',params jsonb DEFAULT '{}',
 headers jsonb DEFAULT '{}',timeout_milliseconds integer DEFAULT 1000)
 RETURNS bigint LANGUAGE sql AS 'SELECT 1::bigint';
DO $$
DECLARE
 staff uuid:=gen_random_uuid(); guest uuid:=gen_random_uuid(); cid uuid:=gen_random_uuid();
 tour uuid; reg uuid; physical uuid; r jsonb; src record; dst record;
 scenario text:=current_setting('fixture.bot');
 via_bot boolean:=scenario IN ('on','priced','waiver','reminder');
 rake_cost integer:=CASE WHEN scenario IN ('priced','waiver','contest') THEN 12000 ELSE 0 END;
 service_cost integer:=CASE WHEN scenario IN ('priced','waiver','contest') THEN 5000 ELSE 0 END;
 first_price integer:=100000+service_cost+CASE WHEN scenario='waiver' THEN 0 ELSE rake_cost END;
 second_price integer:=100000+service_cost+rake_cost; q jsonb;
 move_request uuid:=gen_random_uuid(); ref text; sent bigint:=floor(extract(epoch FROM statement_timestamp()));
BEGIN
 INSERT INTO auth.users(id) VALUES(staff),(guest);
 INSERT INTO public.clubs(id,owner_id,name,region,status) VALUES(cid,staff,'AI Floor TEST','TEST','approved');
 INSERT INTO public.club_cashiers(club_id,user_id) VALUES(cid,staff);
 INSERT INTO public.club_dealer_controls(club_id,user_id) VALUES(cid,staff);
 INSERT INTO public.cashier_tour_settings(club_id,enabled) VALUES(cid,true);
 PERFORM set_config('request.jwt.claim.sub',staff::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff)::text,true);
 SET LOCAL ROLE authenticated;
 r:=public.create_tournament_with_levels_v1(cid,jsonb_build_object('name','AI Floor TEST',
   'start_time',now()+CASE WHEN scenario='reminder' THEN interval '29 minutes' ELSE interval '1 hour' END,'buy_in',100000,'rake_amount',rake_cost,'service_fee_amount',service_cost,
   'starting_stack',20000,'game_type','nlh','minutes_per_level',20,'late_reg_close_level',6),
   '[{"level_number":1,"small_blind":100,"big_blind":200,"ante":0,"duration_minutes":20,"is_break":false}]',gen_random_uuid(),staff);
 tour:=(r->>'tournament_id')::uuid;
 IF tour IS NULL THEN RAISE EXCEPTION 'create %',r; END IF;
 RESET ROLE;
 IF scenario='contest' THEN
   DECLARE competitor uuid:=gen_random_uuid();
   BEGIN
     UPDATE public.tournaments SET free_rake_enabled=true,free_rake_slots=1 WHERE id=tour;
     INSERT INTO auth.users(id) VALUES(competitor);
     INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
       VALUES(cid,guest,111,81,statement_timestamp()-interval '20 seconds'),
             (cid,competitor,111,82,statement_timestamp()-interval '20 seconds');
     SET LOCAL ROLE service_role;
     FOR peer IN 81..82 LOOP
       q:=public.assistant_register_quote(cid,111,peer,tour,peer,sent);
       IF q->>'total' IS DISTINCT FROM '105000' THEN RAISE EXCEPTION 'missing waiver'; END IF;
     END LOOP;
     RETURN;
   END;
 END IF;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 IF via_bot THEN
   RESET ROLE;
   IF scenario='waiver' THEN
     UPDATE public.tournaments SET free_rake_enabled=true,free_rake_slots=1 WHERE id=tour;
   END IF;
   INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
     VALUES(cid,guest,111,81,statement_timestamp()-interval '20 seconds');
   SET LOCAL ROLE service_role;
   q:=public.assistant_register_quote(cid,111,81,tour,101,sent);
   IF q->>'total' IS DISTINCT FROM first_price::text OR q IS DISTINCT FROM public.assistant_register_quote(cid,111,81,tour,101,sent)
     THEN RAISE EXCEPTION 'quote mismatch %',q; END IF;
   IF scenario='waiver' THEN
     -- Another player takes the last waiver after preview. Roll this branch back
     -- to exercise successful confirmation with the original offer afterwards.
     DECLARE competitor uuid:=gen_random_uuid(); fresh jsonb;
     BEGIN
       RESET ROLE;
       INSERT INTO auth.users(id) VALUES(competitor);
       SET LOCAL ROLE service_role;
       fresh:=public.cashier_create_app_registration_v1(tour,competitor);
       IF fresh#>>'{price_snapshot,free_rake_applied}' IS DISTINCT FROM 'true'
         THEN RAISE EXCEPTION 'waiver not consumed'; END IF;
       IF public.assistant_register_confirm(cid,111,81,(q->>'id')::uuid) IS NOT NULL
         THEN RAISE EXCEPTION 'stale discount accepted'; END IF;
       fresh:=public.assistant_register_quote(cid,111,81,tour,105,sent);
       IF fresh->>'total' IS DISTINCT FROM second_price::text OR fresh->>'id' IS NOT DISTINCT FROM q->>'id'
         THEN RAISE EXCEPTION 'missing repriced quote'; END IF;
       RESET ROLE;
       IF EXISTS(SELECT FROM public.tournament_registrations WHERE tournament_id=tour AND player_id=guest)
         OR EXISTS(SELECT FROM public.cashier_buyin_movements WHERE tournament_id=tour)
         THEN RAISE EXCEPTION 'stale quote side effect'; END IF;
       RAISE SQLSTATE 'ZX005';
     EXCEPTION WHEN SQLSTATE 'ZX005' THEN NULL;
     END;
   END IF;
   IF public.assistant_register_confirm(cid,111,82,(q->>'id')::uuid) IS NOT NULL
     THEN RAISE EXCEPTION 'other peer confirmed'; END IF;
   RESET ROLE;
   IF EXISTS(SELECT FROM public.tournament_registrations WHERE tournament_id=tour)
     THEN RAISE EXCEPTION 'premature registration'; END IF;
   SET LOCAL ROLE service_role;
   r:=public.assistant_register_confirm(cid,111,81,(q->>'id')::uuid);
   IF r->>'total' IS DISTINCT FROM first_price::text OR r->>'status' IS DISTINCT FROM 'pending'
     OR public.assistant_register_confirm(cid,111,81,(q->>'id')::uuid) IS DISTINCT FROM r
     THEN RAISE EXCEPTION 'bot confirmation mismatch %',r; END IF;
   RESET ROLE;
   SELECT id INTO STRICT reg FROM public.tournament_registrations WHERE tournament_id=tour;
   IF NOT EXISTS(SELECT FROM public.tournament_registrations WHERE id=reg AND player_id=guest
     AND reference_code=r->>'reference' AND club_id=cid)
     OR EXISTS(SELECT FROM public.cashier_buyin_movements WHERE registration_id=reg)
     THEN RAISE EXCEPTION 'wrong registration or premature payment'; END IF;
   IF scenario='reminder' THEN RETURN; END IF;
 ELSE
 r:=public.cashier_create_app_registration_v1(tour,guest);
 reg:=(r->>'registration_id')::uuid;
 IF reg IS NULL OR (r->>'total_pay')::int IS DISTINCT FROM 100000 THEN RAISE EXCEPTION 'registration %',r; END IF;
 END IF;
 RESET ROLE;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff)::text,true);
 SET LOCAL ROLE authenticated;
 r:=public.cashier_open_shift_v1(cid,0);
 IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'shift %',r; END IF;
 RESET ROLE;
 -- Seed the F&B active-table prerequisite before Floor opens a session.
 IF scenario IN ('staff_food_before','staff_food') THEN
   UPDATE public.game_tables SET status='active' WHERE id IN (
     SELECT id FROM public.game_tables WHERE club_id=cid ORDER BY table_number LIMIT 2);
 END IF;
 FOR physical IN SELECT id FROM public.game_tables WHERE club_id=cid ORDER BY table_number LIMIT 2 LOOP
   SET LOCAL ROLE authenticated;
   r:=public.floor_open_tournament_table_v3(tour,physical,'manual',gen_random_uuid());
   IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'open %',r; END IF;
   RESET ROLE;
 END LOOP;
 SET LOCAL ROLE authenticated;
 r:=public.resolve_cashier_cash_buyin_intent_v1(jsonb_build_object('actor_id',staff,'club_id',cid,'tournament_id',tour,
  'registration_id',reg,'amount',first_price,'request_id',gen_random_uuid()),'record');
 IF r#>>'{result,seating_state}' IS DISTINCT FROM 'seated' THEN RAISE EXCEPTION 'payment %',r; END IF;
 RESET ROLE;
 SELECT t.id,t.table_session_id,s.revision,s.control_epoch,p.entry_id INTO STRICT src
 FROM public.tournament_tables t JOIN public.table_sessions s ON s.id=t.table_session_id
 JOIN public.tournament_seats p ON p.tournament_table_id=t.id AND p.is_active WHERE t.tournament_id=tour;
 SELECT t.id,t.table_session_id,s.revision,s.control_epoch,t.table_number,t.game_table_id INTO STRICT dst
 FROM public.tournament_tables t JOIN public.table_sessions s ON s.id=t.table_session_id
 WHERE t.tournament_id=tour AND t.id<>src.id;
 SET LOCAL ROLE authenticated;
 r:=public.move_player_seat_v4(src.entry_id,src.id,src.table_session_id,dst.id,dst.table_session_id,3,
   src.revision,dst.revision,src.control_epoch,dst.control_epoch,'TEST move',move_request);
 IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'move %',r; END IF;
 IF scenario IN ('staff_food_before','staff_food','native_baseline','native_release') THEN
   IF public.move_player_seat_v4(src.entry_id,src.id,src.table_session_id,dst.id,dst.table_session_id,3,
     src.revision,dst.revision,src.control_epoch,dst.control_epoch,'TEST move',move_request) IS DISTINCT FROM r
   THEN RAISE EXCEPTION 'move replay'; END IF;
   RESET ROLE;
   IF NOT EXISTS(
     SELECT FROM public.tournament_entries e JOIN public.tournament_seats s ON e.seat_id=s.id
     JOIN public.seat_draw_receipts x ON x.entry_id=e.id AND x.seat_id=s.id AND x.cancelled_at IS NULL
     WHERE e.id=src.entry_id AND e.tournament_id=tour AND e.player_id=guest AND s.player_id=guest
       AND s.is_active AND s.tournament_table_id=dst.id AND s.table_session_id=dst.table_session_id
       AND x.table_id=dst.game_table_id AND e.seat_number=3 AND s.seat_number=3
       AND e.current_stack=20000 AND s.chip_count=20000
       AND (e.table_id IS NOT DISTINCT FROM dst.game_table_id)=(scenario IN ('staff_food','native_release')))
   THEN RAISE EXCEPTION 'move entry, table, session, stack or receipt mismatch %',scenario; END IF;
   IF scenario='staff_food_before' THEN
     PERFORM set_config('fixture.mismatch','verified',true);
     RETURN;
   END IF;
   SET LOCAL ROLE authenticated;
 END IF;
 -- No assistant link, dispatcher or scheduler required by native dealer operations.
 <<dealer_test>>
 DECLARE
   relief uuid:=gen_random_uuid(); incoming uuid; outgoing record;
   dealer uuid:=gen_random_uuid(); shift_id_test uuid:=gen_random_uuid();
   check_key uuid:=gen_random_uuid(); attendance uuid; first_result jsonb;
   request_key text:='open_manual_'||staff::text||'_'||gen_random_uuid()::text;
   due timestamptz:=now()+interval '35 minutes';
 BEGIN
   INSERT INTO public.dealer_shifts(id,club_id,tour_name,start_time,end_time)
     VALUES(shift_id_test,cid,'AI isolated TEST','00:00','23:59');
   INSERT INTO public.dealers(id,club_id,user_id,full_name,status)
     VALUES(dealer,cid,NULL,'TEST dealer','active');
   SET LOCAL ROLE authenticated;
   first_result:=public.operator_check_in_dealer_v1(dealer,cid,shift_id_test,check_key);
   IF first_result->>'outcome' IS DISTINCT FROM 'checked_in' OR
      public.operator_check_in_dealer_v1(dealer,cid,shift_id_test,check_key) IS DISTINCT FROM first_result
   THEN RAISE EXCEPTION 'checkin %',first_result; END IF;
   RESET ROLE;
   SELECT id INTO STRICT attendance FROM public.dealer_attendance WHERE dealer_id=dealer AND current_state='available';
   PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
   SET LOCAL ROLE service_role;
   BEGIN
     PERFORM public.worker_assign_dealer_to_session_v1(cid,dst.game_table_id,dst.table_session_id,attendance,due,request_key);
     RAISE EXCEPTION 'automatic assignment accepted while disabled';
   EXCEPTION WHEN raise_exception THEN
     IF SQLERRM<>'AUTO_SWING_OFF' THEN RAISE; END IF;
   END;
   PERFORM set_config('request.headers',jsonb_build_object(
     'x-vinpoker-dealer-intent','manual','x-vinpoker-dealer-actor',staff)::text,true);
   first_result:=public.worker_assign_dealer_to_session_v1(cid,dst.game_table_id,dst.table_session_id,attendance,due,request_key);
   IF first_result->>'outcome' IS DISTINCT FROM 'ok' THEN RAISE EXCEPTION 'assignment %',first_result; END IF;
   IF public.worker_assign_dealer_to_session_v1(cid,dst.game_table_id,dst.table_session_id,attendance,due,request_key)
     IS DISTINCT FROM first_result THEN RAISE EXCEPTION 'changed assignment replay'; END IF;
   IF public.worker_assign_dealer_to_session_v1(cid,dst.game_table_id,src.table_session_id,attendance,due,request_key)
     ->>'outcome' IS DISTINCT FROM 'idempotency_mismatch' THEN RAISE EXCEPTION 'session conflict'; END IF;
   RESET ROLE;
   PERFORM set_config('request.headers','{}',true);
   IF (SELECT count(*) FROM public.dealer_assignments WHERE club_id=cid)<>1
     OR NOT EXISTS(SELECT FROM public.dealer_assignments WHERE club_id=cid AND dealer_id=dealer
       AND table_id=dst.game_table_id AND table_session_id=dst.table_session_id
       AND status='assigned' AND released_at IS NULL)
     OR (SELECT count(*) FROM floor_private.dealer_initial_assign_receipts a WHERE a.request_key=dealer_test.request_key AND a.result=first_result)<>1
   THEN RAISE EXCEPTION 'assignment or receipt mismatch'; END IF;
   -- Simulate a due assignment. Only the native worker writes the rotation and break.
   INSERT INTO public.club_settings(club_id,auto_swing_enabled) VALUES(cid,true)
     ON CONFLICT(club_id) DO UPDATE SET auto_swing_enabled=true;
   INSERT INTO public.dealers(id,club_id,user_id,full_name,status)
     VALUES(relief,cid,NULL,'TEST relief','active');
   PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff)::text,true);
   SET LOCAL ROLE authenticated;
   r:=public.operator_check_in_dealer_v1(relief,cid,shift_id_test,gen_random_uuid());
   IF r->>'outcome' IS DISTINCT FROM 'checked_in' THEN RAISE EXCEPTION 'relief checkin %',r; END IF;
   RESET ROLE;
   SELECT id INTO STRICT incoming FROM public.dealer_attendance WHERE dealer_id=relief AND current_state='available';
   UPDATE public.dealer_assignments SET assigned_at=now()-interval '35 minutes',swing_due_at=now()
     WHERE id=(first_result->>'assignment_id')::uuid RETURNING id,version,swing_due_at INTO STRICT outgoing;
   IF outgoing.swing_due_at IS NULL OR outgoing.swing_due_at>now() THEN RAISE EXCEPTION 'not due'; END IF;
   PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
   SET LOCAL ROLE service_role;
   r:=public.worker_perform_swing(dst.game_table_id,dst.table_session_id,outgoing.id,30,true,15,60,outgoing.version,incoming,0);
   IF r->>'outcome' IS DISTINCT FROM 'swung' THEN RAISE EXCEPTION 'rotation %',r; END IF;
   RESET ROLE;
   IF (SELECT count(*) FROM public.dealer_assignments WHERE club_id=cid AND released_at IS NULL)<>1
     OR NOT EXISTS(SELECT FROM public.dealer_assignments WHERE club_id=cid AND dealer_id=relief
       AND table_id=dst.game_table_id AND table_session_id=dst.table_session_id
       AND status='assigned' AND released_at IS NULL AND swing_due_at>now())
     OR NOT EXISTS(SELECT FROM public.dealer_assignments WHERE id=outgoing.id AND released_at IS NOT NULL)
   THEN RAISE EXCEPTION 'rotation mismatch'; END IF;
   IF (SELECT count(*) FROM public.dealer_breaks WHERE assignment_id=outgoing.id AND break_end IS NULL
       AND expected_duration_minutes>=15)<>1
     OR NOT EXISTS(SELECT FROM public.dealer_attendance WHERE id=attendance AND current_state='on_break')
   THEN RAISE EXCEPTION 'missing dealer rest'; END IF;
   PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff)::text,true);
 END;
 PERFORM set_config('request.jwt.claim.sub',guest::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',guest)::text,true);
 IF scenario IN ('isolated','native_baseline','native_release') THEN
   RESET ROLE;
   IF (SELECT count(*) FROM public.tournament_seats WHERE entry_id=src.entry_id AND is_active)<>1
   OR NOT EXISTS(SELECT FROM public.tournament_seats s JOIN public.tournament_tables tt ON tt.id=s.tournament_table_id
     WHERE s.entry_id=src.entry_id AND s.player_id=guest AND s.is_active AND s.seat_number=3
     AND tt.id=dst.id AND tt.tournament_id=tour AND tt.table_session_id=dst.table_session_id)
   OR (SELECT count(*) FROM public.cashier_buyin_movements WHERE registration_id=reg)<>1
   OR NOT EXISTS(SELECT FROM public.cashier_buyin_movements m JOIN public.tournament_registrations tr ON tr.id=m.registration_id
     WHERE tr.id=reg AND tr.player_id=guest AND tr.club_id=cid AND tr.tournament_id=tour
     AND m.club_id=cid AND m.tournament_id=tour AND m.amount=first_price AND m.applied_amount=first_price)
   OR (SELECT count(*) FROM public.seat_draw_receipts WHERE entry_id=src.entry_id AND cancelled_at IS NULL)<>1
   OR NOT EXISTS(SELECT FROM public.seat_draw_receipts WHERE entry_id=src.entry_id AND cancelled_at IS NOT NULL)
   THEN RAISE EXCEPTION 'isolated registration, payment or seat mismatch'; END IF;
   -- No AI calls in either native comparison. Use the
   -- archived counter RPCs and real line transitions, not prebuilt orders.
   DECLARE
     tea uuid:=gen_random_uuid(); meal uuid:=gen_random_uuid();
     request_id text:=gen_random_uuid()::text; oid uuid; line_id uuid; items jsonb;
   BEGIN
     INSERT INTO public.fnb_menu_items(id,club_id,name,price_vnd,tracks_inventory)
       VALUES(tea,cid,'TEST tea',15000,false),(meal,cid,'TEST meal',35000,false);
     IF scenario='isolated' THEN
       IF cardinality(public.assistant_fnb_available(cid,jsonb_build_array(
         jsonb_build_object('menu_item_id',tea,'qty',2),
         jsonb_build_object('menu_item_id',meal,'qty',1)),true)) IS DISTINCT FROM 2
       THEN RAISE EXCEPTION 'untracked counter items unavailable'; END IF;
     END IF;
     items:=jsonb_build_array(jsonb_build_object('menu_item_id',tea,'qty',2),
       jsonb_build_object('menu_item_id',meal,'qty',1));
     SET LOCAL ROLE authenticated;
     IF public.fnb_create_order(cid,'counter',NULL,NULL,NULL,items,request_id)->>'error' IS DISTINCT FROM 'Forbidden'
     THEN RAISE EXCEPTION 'guest counter access'; END IF;
     PERFORM set_config('request.jwt.claim.sub',staff::text,true);
     PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff)::text,true);
     r:=public.fnb_create_order(cid,'counter',NULL,NULL,NULL,items,request_id);
     oid:=(r->>'order_id')::uuid;
     IF oid IS NULL OR r->>'subtotal_vnd' IS DISTINCT FROM '65000' THEN RAISE EXCEPTION 'counter creation %',r; END IF;
     r:=public.fnb_create_order(cid,'counter',NULL,NULL,NULL,items,request_id);
     IF (r->>'order_id')::uuid IS DISTINCT FROM oid OR r->>'idempotent' IS DISTINCT FROM 'true'
     THEN RAISE EXCEPTION 'counter duplicate'; END IF;
     IF public.fnb_mark_shipped(oid)->>'error' IS DISTINCT FROM 'BAD_STATE'
     THEN RAISE EXCEPTION 'unpaid delivery'; END IF;
     r:=public.fnb_mark_paid(oid);
     IF r->>'status' IS DISTINCT FROM 'ok' OR public.fnb_mark_paid(oid)->>'idempotent' IS DISTINCT FROM 'true'
     THEN RAISE EXCEPTION 'counter payment %',r; END IF;
     RESET ROLE;
     SELECT id INTO STRICT line_id FROM public.fnb_order_items WHERE order_id=oid AND menu_item_id=tea;
     SET LOCAL ROLE authenticated;
     IF public.fnb_mark_shipped(oid,line_id)->>'all_shipped' IS DISTINCT FROM 'false'
     OR public.fnb_mark_shipped(oid,line_id)->>'idempotent' IS DISTINCT FROM 'true'
     THEN RAISE EXCEPTION 'partial delivery'; END IF;
     IF public.fnb_mark_shipped(oid)->>'all_shipped' IS DISTINCT FROM 'true'
     OR public.fnb_mark_shipped(oid)->>'idempotent' IS DISTINCT FROM 'true'
     THEN RAISE EXCEPTION 'final delivery'; END IF;
     r:=public.fnb_get_report(now()-interval '1 minute',clock_timestamp(),cid);
     IF (r->>'revenue')::numeric IS DISTINCT FROM 65000 THEN RAISE EXCEPTION 'counter revenue mismatch'; END IF;
     RESET ROLE;
     IF (SELECT count(*) FROM public.fnb_order_items WHERE order_id=oid AND line_status='shipped' AND shipped_at IS NOT NULL)<>2
     OR (SELECT count(*) FROM public.fnb_order_events WHERE order_id=oid AND action='paid')<>1
     OR (SELECT count(*) FROM public.fnb_order_events WHERE order_id=oid AND action='line_shipped')<>1
     OR (SELECT count(*) FROM public.fnb_order_events WHERE order_id=oid AND action='shipped')<>1
     THEN RAISE EXCEPTION 'counter receipts'; END IF;
   END;
   IF scenario IN ('native_baseline','native_release') THEN
     DECLARE cur record; second_reg uuid; second_entry uuid; intent jsonb; replay jsonb;
     BEGIN
       PERFORM set_config('request.jwt.claim.sub','',true);
       PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
       SET LOCAL ROLE service_role;
       r:=public.cashier_create_app_reentry_v1(tour,guest);
       IF r->>'error' IS DISTINCT FROM 'entry_not_reenterable'
         THEN RAISE EXCEPTION 'active player allowed to reenter'; END IF;
       RESET ROLE;
       IF (SELECT count(*) FROM public.tournament_registrations WHERE tournament_id=tour)<>1
         THEN RAISE EXCEPTION 'premature reentry'; END IF;
       SELECT revision,control_epoch INTO STRICT cur FROM public.table_sessions WHERE id=dst.table_session_id;
       PERFORM set_config('request.jwt.claim.sub',staff::text,true);
       PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff)::text,true);
       SET LOCAL ROLE authenticated;
       r:=public.floor_bust_player_v3(src.entry_id,cur.revision,cur.control_epoch,20000,gen_random_uuid(),'Native reentry TEST');
       IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'native bust %',r->>'error'; END IF;
       RESET ROLE;
       PERFORM set_config('request.jwt.claim.sub','',true);
       PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
       SET LOCAL ROLE service_role;
       r:=public.cashier_create_app_reentry_v1(tour,guest);
       replay:=public.cashier_create_app_reentry_v1(tour,guest);
       RESET ROLE;
       second_reg:=(r->>'registration_id')::uuid;
       IF second_reg IS NULL OR second_reg=reg OR r->>'status' IS DISTINCT FROM 'pending'
         OR r->>'already_registered' IS DISTINCT FROM 'false'
         OR replay IS DISTINCT FROM (r||'{"already_registered":true}'::jsonb)
         OR r->>'total_pay' IS DISTINCT FROM second_price::text
         OR r#>>'{price_snapshot,source_entry_id}' IS DISTINCT FROM src.entry_id::text
         OR EXISTS(SELECT FROM public.cashier_buyin_movements WHERE registration_id=second_reg)
         OR EXISTS(SELECT FROM public.tournament_seats WHERE tournament_id=tour AND is_active)
         THEN RAISE EXCEPTION 'native pending reentry, price, seat or replay mismatch'; END IF;
       PERFORM set_config('request.jwt.claim.sub',staff::text,true);
       PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff)::text,true);
       SET LOCAL ROLE authenticated;
       intent:=jsonb_build_object('actor_id',staff,'club_id',cid,'tournament_id',tour,
         'registration_id',second_reg,'amount',second_price,'request_id',gen_random_uuid());
       IF public.resolve_cashier_cash_buyin_intent_v1(intent,'read')->>'status' IS DISTINCT FROM 'unknown'
         THEN RAISE EXCEPTION 'nonexistent receipt reported as recorded'; END IF;
       PERFORM set_config('request.jwt.claim.sub',guest::text,true);
       PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',guest)::text,true);
       IF public.resolve_cashier_cash_buyin_intent_v1(intent||jsonb_build_object('actor_id',guest),'record')->>'error'
         IS DISTINCT FROM 'actor_not_allowed' THEN RAISE EXCEPTION 'guest collected reentry'; END IF;
       RESET ROLE;
       IF EXISTS(SELECT FROM public.cashier_buyin_movements WHERE registration_id=second_reg)
         THEN RAISE EXCEPTION 'cash collected on read or denied write'; END IF;
       PERFORM set_config('request.jwt.claim.sub',staff::text,true);
       PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff)::text,true);
       SET LOCAL ROLE authenticated;
       r:=public.resolve_cashier_cash_buyin_intent_v1(intent,'record');
       replay:=public.resolve_cashier_cash_buyin_intent_v1(intent,'record');
       IF public.resolve_cashier_cash_buyin_intent_v1(intent||jsonb_build_object('amount',second_price+1),'record')->>'error'
            IS DISTINCT FROM 'IDEMPOTENCY_CONFLICT'
         OR public.resolve_cashier_cash_buyin_intent_v1(intent||jsonb_build_object('registration_id',reg),'record')->>'error'
            IS DISTINCT FROM 'IDEMPOTENCY_CONFLICT'
         OR public.resolve_cashier_cash_buyin_intent_v1(intent,'read') IS DISTINCT FROM r
         THEN RAISE EXCEPTION 'changed intent accepted or original receipt lost'; END IF;
       PERFORM set_config('request.jwt.claim.sub',guest::text,true);
       PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',guest)::text,true);
       IF public.resolve_cashier_cash_buyin_intent_v1(intent||jsonb_build_object('actor_id',guest),'read')->>'error'
         IS DISTINCT FROM 'actor_not_allowed' THEN RAISE EXCEPTION 'guest read cashier receipt'; END IF;
       RESET ROLE;
       second_entry:=(r#>>'{result,entry_id}')::uuid;
       IF replay IS DISTINCT FROM r OR r#>>'{result,entry_no}' IS DISTINCT FROM '2'
         OR r#>>'{result,seating_state}' IS DISTINCT FROM 'seated' OR second_entry=src.entry_id
         OR (SELECT count(*) FROM public.tournament_registrations WHERE tournament_id=tour)<>2
         OR (SELECT count(*) FROM public.cashier_buyin_movements WHERE tournament_id=tour)<>2
         OR (SELECT count(DISTINCT registration_id) FROM public.cashier_buyin_movements
           WHERE tournament_id=tour AND club_id=cid AND registration_id IN (reg,second_reg)
           AND actor_id=staff AND method='cash' AND direction='in' AND purpose='buyin'
           AND amount=applied_amount AND amount=CASE WHEN registration_id=reg THEN first_price ELSE second_price END)<>2
         OR NOT EXISTS(SELECT FROM public.tournament_entries WHERE id=src.entry_id AND status='busted' AND current_stack=0)
         OR (SELECT count(*) FROM public.tournament_seats WHERE tournament_id=tour AND is_active)<>1
         OR NOT EXISTS(SELECT FROM public.tournament_entries e JOIN public.tournament_seats s ON e.seat_id=s.id
           JOIN public.tournament_tables t ON t.id=s.tournament_table_id AND t.table_session_id=s.table_session_id
           JOIN public.seat_draw_receipts x ON x.seat_id=s.id AND x.entry_id=e.id AND x.cancelled_at IS NULL
           WHERE e.id=second_entry AND s.entry_id=e.id AND e.player_id=guest AND s.player_id=guest
             AND e.tournament_id=tour AND t.tournament_id=tour AND s.is_active AND e.seat_number=s.seat_number
             AND x.table_id=t.game_table_id AND e.current_stack=20000 AND s.chip_count=20000)
         THEN RAISE EXCEPTION 'native reentry cash, seat or stack mismatch'; END IF;
       PERFORM set_config('fixture.native_reentry','verified',true);
     END;
   END IF;
   IF scenario IN ('native_baseline','native_release') AND EXISTS(
     SELECT FROM pg_stat_xact_user_functions
     WHERE schemaname='public' AND funcname ~ '^assistant_' AND calls>0)
   THEN RAISE EXCEPTION 'unexpected assistant function in native path'; END IF;
   PERFORM set_config('fixture.isolation','verified',true);
   RETURN;
 END IF;
 r:=public.assistant_my_registration(cid,reg);
 IF (r @> jsonb_build_object('seat','current','payment','confirmed','collection','matched','tableNumber',dst.table_number,'seatNumber',3))
 IS NOT TRUE THEN RAISE EXCEPTION 'read %',r; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM public.tournament_seats WHERE entry_id=src.entry_id AND is_active)<>1
 OR (SELECT count(*) FROM public.cashier_buyin_movements WHERE registration_id=reg)<>1
 OR (SELECT count(*) FROM public.seat_draw_receipts WHERE entry_id=src.entry_id AND cancelled_at IS NULL)<>1
 OR NOT EXISTS(SELECT FROM public.seat_draw_receipts WHERE entry_id=src.entry_id AND cancelled_at IS NOT NULL)
 THEN RAISE EXCEPTION 'duplicate or missing payment or seat proof'; END IF;
 IF NOT via_bot THEN INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES(cid,guest,111,81,statement_timestamp()-interval '20 seconds'); END IF;
 SELECT upper(reference_code) INTO STRICT ref FROM public.tournament_registrations WHERE id=reg;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 IF public.assistant_ticket(cid,111,81,ref,sent) IS DISTINCT FROM r
 OR public.assistant_ticket(cid,111,82,ref,sent) IS NOT NULL
 THEN RAISE EXCEPTION 'linked ticket mismatch'; END IF;
 IF via_bot THEN
   DECLARE
     second_reg uuid; second_ref text; intent jsonb; intent_result jsonb; prior jsonb; cur record;
   BEGIN
     IF public.assistant_reentry_quote(cid,111,81,tour,102,sent) IS NOT NULL
       THEN RAISE EXCEPTION 'active reentry'; END IF;
     RESET ROLE;
     SELECT revision,control_epoch INTO STRICT cur FROM public.table_sessions WHERE id=dst.table_session_id;
     PERFORM set_config('request.jwt.claim.sub',staff::text,true);
     PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff)::text,true);
     SET LOCAL ROLE authenticated;
     r:=public.floor_bust_player_v3(src.entry_id,cur.revision,cur.control_epoch,20000,gen_random_uuid(),'AI reentry TEST');
     IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'bust %',r; END IF;
     RESET ROLE;
     PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
     SET LOCAL ROLE service_role;
     q:=public.assistant_reentry_quote(cid,111,81,tour,103,sent);
     IF q->>'total' IS DISTINCT FROM second_price::text THEN RAISE EXCEPTION 'reentry quote %',q; END IF;
     IF public.assistant_register_confirm(cid,111,81,(q->>'id')::uuid) IS NOT NULL
       THEN RAISE EXCEPTION 'first registration accepted reentry'; END IF;
     r:=public.assistant_reentry_confirm(cid,111,81,(q->>'id')::uuid);
     IF r->>'status' IS DISTINCT FROM 'pending' OR r IS DISTINCT FROM public.assistant_reentry_confirm(cid,111,81,(q->>'id')::uuid)
       THEN RAISE EXCEPTION 'reentry confirmation %',r; END IF;
     second_ref:=upper(r->>'reference');
     RESET ROLE;
     SELECT id INTO STRICT second_reg FROM public.tournament_registrations
       WHERE source_entry_id=src.entry_id AND player_id=guest AND upper(reference_code)=second_ref;
     IF second_ref=ref THEN RAISE EXCEPTION 'reference reused'; END IF;
     PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff)::text,true);
     SET LOCAL ROLE authenticated;
     intent:=jsonb_build_object('actor_id',staff,'club_id',cid,'tournament_id',tour,
       'registration_id',second_reg,'amount',second_price,'request_id',gen_random_uuid());
     r:=public.resolve_cashier_cash_buyin_intent_v1(intent,'record');
     IF r#>>'{result,entry_no}' IS DISTINCT FROM '2' OR r#>>'{result,seating_state}' IS DISTINCT FROM 'seated'
       OR r IS DISTINCT FROM public.resolve_cashier_cash_buyin_intent_v1(intent,'record')
       THEN RAISE EXCEPTION 'reentry payment %',r; END IF;
     intent_result:=r->'result';
     RESET ROLE;
     IF (SELECT count(*) FROM public.cashier_buyin_movements WHERE registration_id=second_reg)<>1
       OR (SELECT count(*) FROM public.tournament_seats WHERE tournament_id=tour AND is_active)<>1
       THEN RAISE EXCEPTION 'reentry duplication'; END IF;
     PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
     SET LOCAL ROLE service_role;
     r:=public.assistant_reentry_confirm(cid,111,81,(q->>'id')::uuid);
     IF upper(r->>'reference') IS DISTINCT FROM second_ref OR r->>'status' IS DISTINCT FROM 'confirmed'
       OR public.assistant_reentry_quote(cid,111,81,tour,104,sent) IS NOT NULL
       THEN RAISE EXCEPTION 'replay after payment %',r; END IF;
     prior:=public.assistant_ticket(cid,111,81,ref,sent);
     r:=public.assistant_ticket(cid,111,81,second_ref,sent);
     IF prior IS NULL OR prior ?| ARRAY['tableNumber','seatNumber'] OR prior->>'reentry' IS DISTINCT FROM 'false'
       OR (r @> '{"reentry":true,"payment":"confirmed","collection":"matched","seat":"current"}') IS NOT TRUE
       THEN RAISE EXCEPTION 'reentry tickets % %',prior,r; END IF;
     RESET ROLE;
     IF NOT EXISTS(SELECT FROM public.tournament_seats s JOIN public.tournament_tables t ON t.id=s.tournament_table_id
       WHERE s.is_active AND s.entry_id=(intent_result->>'entry_id')::uuid AND s.player_id=guest
       AND t.table_number=(r->>'tableNumber')::integer AND s.seat_number=(r->>'seatNumber')::integer)
       THEN RAISE EXCEPTION 'wrong second seat'; END IF;
     IF (SELECT count(*) FROM public.tournament_registrations WHERE tournament_id=tour)<>2
       OR (SELECT count(*) FROM public.cashier_buyin_movements WHERE tournament_id=tour)<>2
       OR NOT EXISTS(SELECT FROM public.tournament_entries WHERE id=src.entry_id AND status='busted' AND current_stack=0)
       THEN RAISE EXCEPTION 'replay changed first entry or duplicated payment'; END IF;
     -- Capture the live TEST cohort in a synthetic reporting window.
     INSERT INTO public.assistant_owner_support_days(club_id,business_day,report)
     VALUES(cid,current_date,jsonb_build_object('start',now()-interval '1 hour','endExclusive',now()+interval '1 hour',
       'timezone','Asia/Ho_Chi_Minh','revision',1))
     RETURNING report->'registrations' INTO r;
     IF jsonb_array_length(r->'created') IS DISTINCT FROM 2 OR jsonb_array_length(r->'players') IS DISTINCT FROM 1
       OR r->'reentries' IS DISTINCT FROM jsonb_build_array(second_reg)
       OR r->'bot' IS DISTINCT FROM r->'paid' OR jsonb_array_length(r->'paid') IS DISTINCT FROM 2
       OR r#>'{seatCheck,botPaid}' IS DISTINCT FROM r->'paid'
       OR r#>'{seatCheck,states}' IS DISTINCT FROM jsonb_build_object(reg::text,'closed',second_reg::text,'seated')
       THEN RAISE EXCEPTION 'owner cohort mismatch %',r; END IF;
     IF (SELECT sum(applied_amount) FROM public.cashier_buyin_movements WHERE tournament_id=tour)
       IS DISTINCT FROM first_price+second_price THEN RAISE EXCEPTION 'collection mismatch'; END IF;
     PERFORM set_config('request.jwt.claim.sub',staff::text,true);
     PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff)::text,true);
     SET LOCAL ROLE authenticated;
     IF current_setting('fixture.check_refresh',true)='yes' THEN
       r:=public.assistant_owner_paid_seats(cid,current_date,1);
       IF r->'states' IS DISTINCT FROM jsonb_build_object(reg::text,'closed',second_reg::text,'seated')
         OR r-'asOf'-'states' IS DISTINCT FROM jsonb_build_object('club',cid,'day',current_date,'revision',1)
       THEN RAISE EXCEPTION 'owner refresh after native reentry'; END IF;
       PERFORM set_config('fixture.refresh_result','verified',true);
     END IF;
     r:=public.assistant_bot_fees(cid,current_date,1,tour);
     IF (r @> jsonb_build_object('rake',first_price+second_price-200000-2*service_cost,
       'serviceFee',2*service_cost,'orders',jsonb_build_array(
         jsonb_build_object('id',reg,'state','verified','rake',first_price-100000-service_cost,'serviceFee',service_cost),
         jsonb_build_object('id',second_reg,'state','verified','rake',rake_cost,'serviceFee',service_cost))))
       IS NOT TRUE OR jsonb_array_length(r->'orders')<>2 THEN RAISE EXCEPTION 'fee mismatch %',r; END IF;
     RESET ROLE;
     IF current_setting('fixture.check_refresh',true)='yes' THEN
       IF (SELECT count(*) FROM jsonb_array_elements(r->'orders') x
         JOIN public.assistant_registration_quotes q ON q.registration_id=(x->>'id')::uuid
         WHERE (x#>>'{confirmation,at}')::timestamptz=q.confirmed_at
           AND x#>>'{confirmation,kind}'=CASE WHEN q.registration_id=reg THEN 'initial' ELSE 'reentry' END
           AND NOT (x ?| ARRAY['binding','chat','actor','terms','quote']))<>2
       THEN RAISE EXCEPTION 'missing fee confirmation receipts'; END IF;
       -- Inject a mismatched quote only inside this disposable subtransaction.
       BEGIN
         UPDATE public.assistant_registration_quotes SET terms=jsonb_set(terms,'{price,rake}','0')
           WHERE registration_id=second_reg;
         SET LOCAL ROLE authenticated;
         r:=public.assistant_bot_fees(cid,current_date,1,tour);
         IF (r @> jsonb_build_object('rake',12000,'serviceFee',5000,'orders',jsonb_build_array(
           jsonb_build_object('id',second_reg,'state','review','confirmation',NULL,'rake',NULL,'serviceFee',NULL))))
           IS NOT TRUE THEN RAISE EXCEPTION 'unmatched quote in fee total'; END IF;
         RAISE SQLSTATE 'P9901';
       EXCEPTION WHEN SQLSTATE 'P9901' THEN NULL; END;
       PERFORM set_config('fixture.confirmation_check','verified',true);
       r:=public.assistant_digest_metrics_v2(cid,now()-interval '1 hour',now()+interval '2 hours');
       IF NOT (r @> '{"registered_players":{"value":1},"attendance_players":{"value":1},"entries_count":{"value":2},
               "rake_paid_vnd":{"value":24000},"service_fee_paid_vnd":{"value":10000}}')
         OR EXISTS(SELECT FROM public.assistant_owner_support_days WHERE club_id=cid AND digest_v2 IS NOT NULL)
         THEN RAISE EXCEPTION 'native fees or default gate %',r; END IF;
       r:=public.assistant_digest_operating_projection(cid,now()-interval '1 hour',now()+interval '2 hours')->'sources';
       IF (r->'finance' @> jsonb_build_array(jsonb_build_object('tour',tour,'originReview',2,'bot',NULL))) IS NOT TRUE
       THEN RAISE EXCEPTION 'quotes after statement cutoff included'; END IF;
       PERFORM set_config('fixture.finance_ids',jsonb_build_array(cid,tour,reg,second_reg)::text,true);
       IF jsonb_array_length(r->'guests') IS DISTINCT FROM 1 OR jsonb_array_length(r#>'{guests,0}') IS DISTINCT FROM 2
         OR (SELECT count(*) FROM jsonb_array_elements(r#>'{guests,0}') x
           WHERE x->>'tour'=tour::text AND x#>>'{fees,rake}'='12000' AND x#>>'{fees,service}'='5000'
             AND jsonb_array_length(x#>'{fees,receipts}')>0 AND jsonb_array_length(x->'entries')=1)<>2
         OR r::text LIKE '%player_id%' THEN RAISE EXCEPTION 'native reentry sources'; END IF;
       PERFORM set_config('fixture.v2_native','verified',true);
     END IF;
     PERFORM set_config('fixture.reentry','verified',true);
   END;
 END IF;
END $$;
-- Native quotes use clock_timestamp(). Only the next statement can include both.
DO $$
DECLARE ids jsonb; cid uuid; tour uuid; r jsonb;
BEGIN
 IF current_setting('fixture.v2_native',true) IS DISTINCT FROM 'verified' THEN RETURN; END IF;
 ids:=current_setting('fixture.finance_ids')::jsonb;
 cid:=(ids->>0)::uuid; tour:=(ids->>1)::uuid;
 r:=public.assistant_digest_operating_projection(cid,now()-interval '1 hour',now()+interval '2 hours');
 IF (r#>'{sources,finance}' @> jsonb_build_array(jsonb_build_object('tour',tour,'buys',2,'waiting',0,
   'bot',jsonb_build_object('ids',jsonb_build_array(ids->2,ids->3),'rake',24000,'service',10000)))) IS NOT TRUE
 THEN RAISE EXCEPTION 'native Finance mismatch'; END IF;
 IF public.assistant_owner_tour_cohort(r->'sources',r->'metrics')
    IS DISTINCT FROM '{"guests":1,"registrations":2,"attended":1}'::jsonb
 THEN RAISE EXCEPTION 'initial and reentry not deduplicated in Owner summary'; END IF;
 BEGIN
   UPDATE public.assistant_registration_quotes SET terms=jsonb_set(terms,'{price,rake}','0')
     WHERE registration_id=(ids->>3)::uuid;
   r:=public.assistant_digest_operating_projection(cid,now()-interval '1 hour',now()+interval '2 hours');
   IF (r#>'{sources,finance}' @> jsonb_build_array(jsonb_build_object(
     'tour',tour,'originReview',1,'bot',NULL,'rake',24000))) IS NOT TRUE
   THEN RAISE EXCEPTION 'mismatched quote attributed to bot'; END IF;
   RAISE SQLSTATE 'P9902';
 EXCEPTION WHEN SQLSTATE 'P9902' THEN NULL; END;
END $$;
SELECT 'PASS Finance source before and after quote cutoff, mismatched reentry excluded' WHERE current_setting('fixture.v2_native',true)='verified';
SELECT current_setting('fixture.bot') IN ('contest','staff_food','reminder') AS keep_fixture \gset
\if :{?clock_check}
DO $clock$
DECLARE a uuid; ref text; sec bigint:=floor(extract(epoch FROM statement_timestamp()));
 token uuid; expected text; target jsonb;
BEGIN
 SELECT r.club_id,upper(r.reference_code),to_char(t.start_time AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI "UTC"')
 INTO STRICT a,ref,expected FROM public.tournament_registrations r JOIN public.tournaments t ON t.id=r.tournament_id;
 ALTER TABLE public.club_settings ADD COLUMN IF NOT EXISTS timezone text;
 INSERT INTO public.club_settings(club_id,timezone) VALUES(a,'Asia/Ho_Chi_Minh')
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
 SET LOCAL ROLE service_role;
 IF public.assistant_reminder_set(a,111,81,10,sec,ref,'vi',true) IS DISTINCT FROM 'on'
 THEN RAISE EXCEPTION 'reminder consent'; END IF;
 token:=(public.assistant_reminder_claim(a,111)->>'attempt')::uuid;
 IF token IS NULL OR public.assistant_reminder_authorize(gen_random_uuid(),111,token) IS NOT NULL
 OR public.assistant_reminder_authorize(a,222,token) IS NOT NULL THEN RAISE EXCEPTION 'clock scope'; END IF;
 target:=public.assistant_reminder_authorize(a,111,token);
 IF target IS DISTINCT FROM jsonb_build_object('chat',81,'locale','vi','start',expected,'zone','Asia/Ho_Chi_Minh')
 OR public.assistant_reminder_authorize(a,111,token) IS NOT NULL THEN RAISE EXCEPTION 'clock mismatch or replay'; END IF;
END $clock$;
ROLLBACK;
SELECT 'PASS reminder club time and unchanged UTC instant';
\elif :keep_fixture
COMMIT;
\else
SELECT 'PASS reproduced mismatched entry table before correction' WHERE current_setting('fixture.mismatch',true)='verified';
SELECT 'PASS V2 native fee split' WHERE current_setting('fixture.v2_native',true)='verified';
SELECT 'PASS initial and reentry quote receipts, mismatched fee excluded' WHERE current_setting('fixture.confirmation_check',true)='verified';
SELECT 'PASS isolated native reentry' WHERE current_setting('fixture.native_reentry',true)='verified';
SELECT 'PASS native stack without AI' WHERE current_setting('fixture.isolation',true)='verified';
SELECT 'PASS owner refresh after native reentry' WHERE current_setting('fixture.refresh_result',true)='verified';
SELECT 'PASS native reentry, replay, current seat and owner fees' WHERE current_setting('fixture.reentry',true)='verified';
ROLLBACK;
SELECT 'PASS native Cashier payment and Floor move, dealer check-in, assignment replay, session conflict, receipt, rotation, break and linked ticket' WHERE current_setting('fixture.bot') NOT IN ('isolated','native_baseline','native_release','staff_food_before');
\endif
