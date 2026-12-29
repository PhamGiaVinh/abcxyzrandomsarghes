-- Synthetic event attached to the retained paid fixture. Native handoff from end-flight onwards.
BEGIN;
DO $$ BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname='pg_net') THEN RAISE EXCEPTION 'isolated archive required'; END IF;
END $$;
CREATE FUNCTION pg_temp.check_final(reg uuid,expected jsonb) RETURNS void LANGUAGE plpgsql AS $$
DECLARE x record; proof jsonb; bot jsonb; prev text:=current_setting('request.jwt.claims');
 sent bigint:=floor(extract(epoch FROM statement_timestamp()));
BEGIN
 SELECT r.club_id,r.player_id,upper(r.reference_code) ref INTO STRICT x FROM public.tournament_registrations r WHERE r.id=reg;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',x.player_id)::text,true);
 SET LOCAL ROLE authenticated;
 proof:=public.assistant_my_registration(x.club_id,reg);
 IF public.assistant_my_registration(gen_random_uuid(),reg) IS NOT NULL THEN RAISE EXCEPTION 'foreign club'; END IF;
 RESET ROLE;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 bot:=public.assistant_ticket(x.club_id,111,81,x.ref,sent);
 IF public.assistant_ticket(x.club_id,111,82,x.ref,sent) IS NOT NULL THEN RAISE EXCEPTION 'foreign chat'; END IF;
 RESET ROLE;
 PERFORM set_config('request.jwt.claims',prev,true);
 IF proof IS DISTINCT FROM bot OR (proof @> '{"seat":"flight_ended","payment":"confirmed","collection":"matched"}') IS NOT TRUE
 OR proof ?| ARRAY['tableNumber','seatNumber'] OR proof->'finalDay' IS DISTINCT FROM expected
 THEN RAISE EXCEPTION 'final mismatch % vs %',proof->'finalDay',expected; END IF;
END $$;
DO $$
DECLARE x record; ev uuid; fin uuid; tab uuid; phys uuid; r jsonb; bag uuid; ver integer; req uuid:=gen_random_uuid();
 dealer uuid:=gen_random_uuid(); shiftkey uuid:=gen_random_uuid(); att uuid; ticket jsonb; src record; dst record;
BEGIN
 SELECT r.id,r.club_id,r.player_id,r.tournament_id,upper(r.reference_code) ref,e.table_id,c.owner_id,l.id binding,
   s.table_session_id sid,s.entry_number
 INTO STRICT x FROM public.tournament_registrations r
 JOIN public.tournament_entries e ON e.registration_id=r.id AND e.status='seated' AND e.seat_number=4
 JOIN public.tournament_seats s ON s.id=e.seat_id AND s.is_active
 JOIN public.clubs c ON c.id=r.club_id
 JOIN public.assistant_links l ON l.club_id=r.club_id AND l.actor=r.player_id AND l.bot=111 AND l.chat=81 AND l.revoked_at IS NULL;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',x.owner_id)::text,true);
 SET LOCAL ROLE authenticated;
 r:=public.create_tournament_with_levels_v1(x.club_id,jsonb_build_object('name','Day 2 TEST',
   'start_time',now()+interval '1 day','buy_in',100000,'rake_amount',0,'service_fee_amount',0,
   'starting_stack',20000,'game_type','nlh','minutes_per_level',20,'late_reg_close_level',6),
   '[{"level_number":1,"small_blind":100,"big_blind":200,"ante":0,"duration_minutes":20,"is_break":false}]',gen_random_uuid(),x.owner_id);
 fin:=(r->>'tournament_id')::uuid;
 RESET ROLE;
 INSERT INTO public.tournament_events(club_id,name,final_tournament_id,itm_percent,buy_in,rake_amount)
 VALUES(x.club_id,'Final TEST',fin,100,100000,0) RETURNING id INTO ev;
 UPDATE public.tournaments SET event_id=ev,phase='final' WHERE id=fin;
 UPDATE public.tournaments SET event_id=ev,phase='flight',flight_label='TEST A' WHERE id=x.tournament_id;
 INSERT INTO public.multi_day_qualification_rules_v1(event_id,club_id,final_tournament_id,policy,itm_percent,day2_percent,
 min_cash_x,buy_in_vnd,rake_vnd,configured_by) VALUES(ev,x.club_id,fin,'SELECT_LARGEST',100,100,0,100000,0,x.owner_id);
 INSERT INTO public.multi_day_package_release_v1(id,enabled,allowed_club_ids) VALUES(true,true,ARRAY[x.club_id])
 ON CONFLICT(id) DO UPDATE SET enabled=true,allowed_club_ids=excluded.allowed_club_ids;
 INSERT INTO public.tournament_chip_counts(tournament_id,player_id,entry_number,chip_count)
 VALUES(x.tournament_id,x.player_id,x.entry_number,20000) ON CONFLICT DO NOTHING;
 INSERT INTO public.dealer_shifts(id,club_id,tour_name,start_time,end_time) VALUES(shiftkey,x.club_id,'Final TEST','00:00','23:59');
 INSERT INTO public.dealers(id,club_id,user_id,full_name,status) VALUES(dealer,x.club_id,NULL,'Final TEST','active');
 SET LOCAL ROLE authenticated;
 r:=public.operator_check_in_dealer_v1(dealer,x.club_id,shiftkey,gen_random_uuid());
 RESET ROLE;
 SELECT id INTO STRICT att FROM public.dealer_attendance WHERE dealer_id=dealer AND current_state='available';
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 PERFORM set_config('request.headers',jsonb_build_object('x-vinpoker-dealer-intent','manual','x-vinpoker-dealer-actor',x.owner_id)::text,true);
 r:=public.worker_assign_dealer_to_session_v1(x.club_id,x.table_id,x.sid,att,now()+interval '35 minutes',
   'open_manual_'||x.owner_id::text||'_'||gen_random_uuid()::text);
 IF r->>'outcome' IS DISTINCT FROM 'ok' THEN RAISE EXCEPTION 'assignment %',r; END IF;
 RESET ROLE;
 PERFORM set_config('request.headers','{}',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',x.owner_id)::text,true);
 SET LOCAL ROLE authenticated;
 PERFORM public.multi_day_end_flight_v1(x.tournament_id,1,gen_random_uuid());
 r:=public.multi_day_record_bag_v1(x.tournament_id,x.player_id,'TEST-01',20000,0,gen_random_uuid());
 PERFORM public.multi_day_seal_bag_v1(x.tournament_id,x.player_id,(r->>'revision')::integer,gen_random_uuid());
 RESET ROLE;
 PERFORM pg_temp.check_final(x.id,NULL);
 SELECT version INTO STRICT ver FROM public.day_close WHERE tournament_id=x.tournament_id;
 SELECT id INTO STRICT bag FROM public.chip_bag WHERE tournament_id=x.tournament_id AND sealed;
 SET LOCAL ROLE authenticated;
 PERFORM public.multi_day_close_bagging_v1(x.tournament_id,ver,gen_random_uuid());
 r:=public.multi_day_qualification_preview_v1(ev);
 IF r->>'state' IS DISTINCT FROM 'READY' THEN RAISE EXCEPTION 'not ready %',r->>'state'; END IF;
 RESET ROLE;
 PERFORM pg_temp.check_final(x.id,NULL);
 SET LOCAL ROLE authenticated;
 PERFORM public.multi_day_lock_qualification_v1(ev,ARRAY[bag],r->>'sourceHash',gen_random_uuid());
 RESET ROLE;
 PERFORM pg_temp.check_final(x.id,'{"seat":"waiting"}');
 SELECT g.id INTO STRICT phys FROM public.game_tables g WHERE g.club_id=x.club_id
 AND NOT EXISTS(SELECT FROM public.table_sessions z WHERE z.game_table_id=g.id AND z.closed_at IS NULL)
 ORDER BY g.table_number LIMIT 1;
 UPDATE public.game_tables SET status='active' WHERE id=phys;
 SET LOCAL ROLE authenticated;
 r:=public.floor_open_tournament_table_v3(fin,phys,'manual',gen_random_uuid());
 IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'open %',r; END IF;
 RESET ROLE;
 SELECT id INTO STRICT tab FROM public.tournament_tables WHERE tournament_id=fin AND game_table_id=phys;
 SET LOCAL ROLE authenticated;
 r:=public.multi_day_seat_final_v1(ev,x.player_id,tab,7,0,req);
 IF r->>'state' IS DISTINCT FROM 'SEATED' OR public.multi_day_seat_final_v1(ev,x.player_id,tab,7,0,req)->>'idempotent' IS DISTINCT FROM 'true'
 THEN RAISE EXCEPTION 'final seat'; END IF;
 RESET ROLE;
 SELECT jsonb_build_object('seat','current','tableNumber',t.table_number,'seatNumber',7)
 INTO STRICT ticket FROM public.tournament_tables t WHERE t.id=tab;
 PERFORM pg_temp.check_final(x.id,ticket);
 UPDATE public.multi_day_package_release_v1 SET enabled=false WHERE id;
 PERFORM pg_temp.check_final(x.id,NULL);
 UPDATE public.multi_day_package_release_v1 SET enabled=true WHERE id;
 IF public.assistant_fnb_destination(x.club_id,x.binding,x.id) IS NOT NULL
 OR public.assistant_registration_status(x.club_id,x.owner_id,x.id) IS NOT NULL
 THEN RAISE EXCEPTION 'old food destination or unrelated player'; END IF;
 IF (SELECT count(*) FROM public.cashier_buyin_movements WHERE registration_id=x.id)<>1
 OR EXISTS(SELECT FROM public.cashier_buyin_movements WHERE tournament_id=fin)
 OR EXISTS(SELECT FROM public.tournament_registrations WHERE tournament_id=fin)
 THEN RAISE EXCEPTION 'unexpected second payment'; END IF;
 SELECT g.id INTO STRICT phys FROM public.game_tables g WHERE g.club_id=x.club_id
 AND NOT EXISTS(SELECT FROM public.table_sessions z WHERE z.game_table_id=g.id AND z.closed_at IS NULL)
 ORDER BY g.table_number LIMIT 1;
 UPDATE public.game_tables SET status='active' WHERE id=phys;
 SET LOCAL ROLE authenticated;
 r:=public.floor_open_tournament_table_v3(fin,phys,'manual',gen_random_uuid());
 IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'open next %',r; END IF;
 RESET ROLE;
 SELECT e.id entry,t.table_session_id sid,z.revision,z.control_epoch epoch INTO STRICT src
 FROM public.tournament_entries e JOIN public.tournament_tables t ON t.tournament_id=e.tournament_id
 JOIN public.table_sessions z ON z.id=t.table_session_id WHERE t.id=tab AND e.player_id=x.player_id;
 SELECT t.id,t.table_session_id sid,t.table_number,z.revision,z.control_epoch epoch INTO STRICT dst
 FROM public.tournament_tables t JOIN public.table_sessions z ON z.id=t.table_session_id
 WHERE t.tournament_id=fin AND t.game_table_id=phys;
 SET LOCAL ROLE authenticated;
 r:=public.move_player_seat_v5(src.entry,tab,src.sid,dst.id,dst.sid,5,src.revision,dst.revision,
   src.epoch,dst.epoch,'TEST final',gen_random_uuid());
 IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'move %',r; END IF;
 RESET ROLE;
 SET CONSTRAINTS ALL IMMEDIATE;
 PERFORM pg_temp.check_final(x.id,jsonb_build_object('seat','current','tableNumber',dst.table_number,'seatNumber',5));
 IF (SELECT count(*) FROM public.tournament_seats WHERE tournament_id=fin AND is_active AND chip_count=20000)<>1
 OR (SELECT count(*) FROM public.multi_day_final_seatings_v1 m JOIN public.seat_draw_receipts d ON d.id=m.receipt_id
   WHERE m.entry_id=src.entry AND m.seed_stack=20000 AND d.seat_number=7 AND d.cancelled_at IS NOT NULL)<>1
 THEN RAISE EXCEPTION 'stale seat or seed changed'; END IF;
 UPDATE public.seat_draw_receipts SET cancelled_at=now(),status='cancelled' WHERE entry_id=src.entry AND cancelled_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'missing receipt'; END IF;
 PERFORM pg_temp.check_final(x.id,NULL);
END $$;
SELECT 'PASS final customer, native end, seal, close, qualification, seating, replay, move, gate and stale receipt';
ROLLBACK;
