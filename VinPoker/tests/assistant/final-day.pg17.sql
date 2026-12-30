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
CREATE FUNCTION pg_temp.final_journey(mode_name text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE multi boolean:=mode_name IN ('SELECT_LARGEST','SUM_STACKS'); second_flight uuid; second_reg uuid; flight record; bags uuid[]:='{}';
 carry integer:=CASE mode_name WHEN 'SUM_STACKS' THEN 45000 WHEN 'SELECT_LARGEST' THEN 25000 ELSE 20000 END;
 seed integer:=carry; rev integer:=0; correction uuid:=gen_random_uuid(); held uuid:=gen_random_uuid(); part uuid; q uuid; prior jsonb; summary jsonb; sent bigint:=floor(extract(epoch FROM statement_timestamp()));
 x record; ev uuid; fin uuid; tab uuid; phys uuid; r jsonb; bag uuid; ver integer; req uuid:=gen_random_uuid();
 dealer uuid; shiftkey uuid; att uuid; ticket jsonb; src record; dst record;
 second_guest uuid; second_binding uuid; second_chat bigint:=81;
BEGIN
 SELECT r.id,r.club_id,r.player_id,r.tournament_id,upper(r.reference_code) ref,e.table_id,c.owner_id,l.id binding,
   s.table_session_id sid,s.entry_number
 INTO STRICT x FROM public.tournament_registrations r
 JOIN public.tournament_entries e ON e.registration_id=r.id AND e.status='seated'
   AND e.seat_number=CASE WHEN mode_name='payout' THEN 3 ELSE 4 END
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
 IF mode_name='payout' THEN
   INSERT INTO public.tournament_prizes(tournament_id,position,percentage,amount) VALUES(fin,1,65,130000),(fin,2,35,70000);
   UPDATE public.club_settings SET player_history_enabled=true WHERE club_id=x.club_id;
 END IF;
 INSERT INTO public.multi_day_qualification_rules_v1(event_id,club_id,final_tournament_id,policy,itm_percent,day2_percent,
 min_cash_x,buy_in_vnd,rake_vnd,configured_by) VALUES(ev,x.club_id,fin,CASE WHEN multi THEN mode_name ELSE 'SELECT_LARGEST' END,100,100,0,100000,0,x.owner_id);
 INSERT INTO public.multi_day_package_release_v1(id,enabled,allowed_club_ids) VALUES(true,true,ARRAY[x.club_id])
 ON CONFLICT(id) DO UPDATE SET enabled=true,allowed_club_ids=excluded.allowed_club_ids;
 IF multi OR mode_name='payout' THEN
   second_guest:=x.player_id; second_binding:=x.binding;
   IF mode_name='payout' THEN
     second_guest:=gen_random_uuid(); second_chat:=83;
     INSERT INTO auth.users(id) VALUES(second_guest);
     INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
       VALUES(x.club_id,second_guest,111,second_chat,statement_timestamp()-interval '20 seconds') RETURNING id INTO second_binding;
   END IF;
   SET LOCAL ROLE authenticated;
   r:=public.create_tournament_with_levels_v1(x.club_id,jsonb_build_object('name','Second TEST',
     'start_time',now()+interval '2 hours','buy_in',100000,'rake_amount',0,'service_fee_amount',0,
     'starting_stack',25000,'game_type','nlh','minutes_per_level',20,'late_reg_close_level',6),
     '[{"level_number":1,"small_blind":100,"big_blind":200,"ante":0,"duration_minutes":20,"is_break":false}]',gen_random_uuid(),x.owner_id);
   RESET ROLE;
   second_flight:=(r->>'tournament_id')::uuid;
   UPDATE public.tournaments SET event_id=ev,phase='flight',flight_label='TEST B' WHERE id=second_flight;
   PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
   SET LOCAL ROLE service_role;
   q:=(public.assistant_register_quote(x.club_id,111,second_chat,second_flight,708,sent)->>'id')::uuid;
   r:=public.assistant_register_confirm(x.club_id,111,second_chat,q);
   IF r->>'status' IS DISTINCT FROM 'pending' OR public.assistant_register_confirm(x.club_id,111,second_chat,q) IS DISTINCT FROM r
   THEN RAISE EXCEPTION 'second flight quote or confirmation'; END IF;
   RESET ROLE;
   SELECT registration_id INTO STRICT second_reg FROM public.assistant_registration_quotes
     WHERE id=q AND binding=second_binding AND tournament_id=second_flight;
   IF second_reg IS NULL OR second_reg=x.id THEN RAISE EXCEPTION 'second registration'; END IF;
   PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',x.owner_id)::text,true);
   SELECT g.id INTO STRICT phys FROM public.game_tables g WHERE g.club_id=x.club_id
   AND NOT EXISTS(SELECT FROM public.table_sessions z WHERE z.game_table_id=g.id AND z.closed_at IS NULL)
   ORDER BY g.table_number LIMIT 1;
   UPDATE public.game_tables SET status='active' WHERE id=phys;
   SET LOCAL ROLE authenticated;
   r:=public.floor_open_tournament_table_v3(second_flight,phys,'manual',gen_random_uuid());
   IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'open %',r; END IF;
   r:=public.resolve_cashier_cash_buyin_intent_v1(jsonb_build_object('actor_id',x.owner_id,'club_id',x.club_id,
     'tournament_id',second_flight,'registration_id',second_reg,'amount',100000,'request_id',gen_random_uuid()),'record');
   IF r#>>'{result,seating_state}' IS DISTINCT FROM 'seated' THEN RAISE EXCEPTION 'second cash payment %',r; END IF;
   RESET ROLE;
 END IF;
 FOR flight IN
   SELECT e.registration_id reg,e.player_id guest,e.tournament_id tour,s.entry_number,e.table_id,s.table_session_id sid,s.chip_count chips
   FROM public.tournament_entries e JOIN public.tournament_seats s ON s.id=e.seat_id AND s.is_active
   WHERE (e.registration_id=x.id AND e.player_id=x.player_id) OR (e.registration_id=second_reg AND e.player_id=second_guest)
   ORDER BY (e.registration_id=x.id) DESC
 LOOP
   dealer:=gen_random_uuid(); shiftkey:=gen_random_uuid();
   IF flight.chips IS DISTINCT FROM (CASE WHEN flight.reg=x.id THEN 20000 ELSE 25000 END)
   THEN RAISE EXCEPTION 'unexpected initial stack %',flight.chips; END IF;
   INSERT INTO public.tournament_chip_counts(tournament_id,player_id,entry_number,chip_count)
   VALUES(flight.tour,flight.guest,flight.entry_number,flight.chips) ON CONFLICT DO NOTHING;
   IF mode_name='payout' AND flight.reg=x.id THEN
     SELECT attendance_id INTO STRICT att FROM public.dealer_assignments
     WHERE club_id=x.club_id AND table_id=flight.table_id AND table_session_id=flight.sid
       AND status='assigned' AND released_at IS NULL;
   ELSE
   INSERT INTO public.dealer_shifts(id,club_id,tour_name,start_time,end_time) VALUES(shiftkey,x.club_id,'Final TEST','00:00','23:59');
   INSERT INTO public.dealers(id,club_id,user_id,full_name,status) VALUES(dealer,x.club_id,NULL,'Final TEST','active');
   SET LOCAL ROLE authenticated;
   r:=public.operator_check_in_dealer_v1(dealer,x.club_id,shiftkey,gen_random_uuid());
   RESET ROLE;
   SELECT id INTO STRICT att FROM public.dealer_attendance WHERE dealer_id=dealer AND current_state='available';
   PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
   SET LOCAL ROLE service_role;
   PERFORM set_config('request.headers',jsonb_build_object('x-vinpoker-dealer-intent','manual','x-vinpoker-dealer-actor',x.owner_id)::text,true);
   r:=public.worker_assign_dealer_to_session_v1(x.club_id,flight.table_id,flight.sid,att,now()+interval '35 minutes',
     'open_manual_'||x.owner_id::text||'_'||gen_random_uuid()::text);
   IF r->>'outcome' IS DISTINCT FROM 'ok' THEN RAISE EXCEPTION 'assignment %',r; END IF;
   RESET ROLE;
   PERFORM set_config('request.headers','{}',true);
   END IF;
   PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',x.owner_id)::text,true);
   SET LOCAL ROLE authenticated;
   -- Retain just the active flight for the separate connection tests.
   IF mode_name='race' THEN RETURN; END IF;
   PERFORM public.multi_day_end_flight_v1(flight.tour,1,gen_random_uuid());
   r:=public.multi_day_record_bag_v1(flight.tour,flight.guest,'TEST-'||flight.chips,flight.chips,0,gen_random_uuid());
   PERFORM public.multi_day_seal_bag_v1(flight.tour,flight.guest,(r->>'revision')::integer,gen_random_uuid());
   RESET ROLE;
   IF flight.guest=x.player_id THEN PERFORM pg_temp.check_final(flight.reg,NULL); END IF;
   SELECT version INTO STRICT ver FROM public.day_close WHERE tournament_id=flight.tour;
   SELECT id INTO STRICT bag FROM public.chip_bag WHERE tournament_id=flight.tour AND sealed;
   SET LOCAL ROLE authenticated;
   PERFORM public.multi_day_close_bagging_v1(flight.tour,ver,gen_random_uuid());
   RESET ROLE;
   bags:=array_append(bags,bag);
 END LOOP;
 IF cardinality(bags)<>(CASE WHEN multi OR mode_name='payout' THEN 2 ELSE 1 END) THEN RAISE EXCEPTION 'missing bag'; END IF;
 SET LOCAL ROLE authenticated;
 r:=public.multi_day_qualification_preview_v1(ev);
 IF r->>'state' IS DISTINCT FROM 'READY' THEN RAISE EXCEPTION 'not ready %',r->>'state'; END IF;
 RESET ROLE;
 PERFORM pg_temp.check_final(x.id,NULL);
 SET LOCAL ROLE authenticated;
 PERFORM public.multi_day_lock_qualification_v1(ev,bags,r->>'sourceHash',gen_random_uuid());
 RESET ROLE;
 PERFORM pg_temp.check_final(x.id,'{"seat":"waiting"}');
 IF multi THEN
   SELECT id INTO STRICT part FROM public.multi_day_final_participations_v1
     WHERE event_id=ev AND player_id=x.player_id AND carried_stack=carry AND policy=mode_name
       AND jsonb_array_length(source_bags)=2
       AND selected_bag_id IS NOT DISTINCT FROM CASE WHEN mode_name='SELECT_LARGEST' THEN bags[2] ELSE NULL END;
   IF (SELECT count(*) FROM public.multi_day_nonselected_min_cash_v1 WHERE participation_id=part)
     <> (CASE WHEN mode_name='SELECT_LARGEST' THEN 1 ELSE 0 END)
     OR EXISTS(SELECT FROM public.multi_day_nonselected_min_cash_v1 WHERE participation_id=part AND bag_id<>bags[1])
   THEN RAISE EXCEPTION 'nonselected bag attribution'; END IF;
   PERFORM pg_temp.check_final(second_reg,'{"seat":"waiting"}');
   seed:=carry+100;
   PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',x.player_id)::text,true);
   SET LOCAL ROLE authenticated;
   BEGIN
     PERFORM public.multi_day_correct_final_seed_v1(ev,x.player_id,seed,0,'TEST recount','TEST-01',correction);
     RAISE EXCEPTION 'guest correction accepted';
   EXCEPTION WHEN insufficient_privilege THEN
     IF SQLERRM<>'multi_day_final_correction_owner_required' THEN RAISE; END IF;
   END;
   RESET ROLE;
   PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',x.owner_id)::text,true);
   SET LOCAL ROLE authenticated;
   r:=public.multi_day_correct_final_seed_v1(ev,x.player_id,seed,0,'TEST recount','TEST-01',correction);
   IF (r @> jsonb_build_object('state','REVISED_PRE_SEAT','priorStack',carry,'seedStack',seed,'seedRevision',1)) IS NOT TRUE
     OR public.multi_day_correct_final_seed_v1(ev,x.player_id,seed,0,'TEST recount','TEST-01',correction)->>'idempotent' IS DISTINCT FROM 'true'
   THEN RAISE EXCEPTION 'seed replay'; END IF;
   RESET ROLE;
   rev:=1;
   PERFORM pg_temp.check_final(x.id,'{"seat":"waiting"}');
   PERFORM pg_temp.check_final(second_reg,'{"seat":"waiting"}');
 END IF;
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
 IF multi THEN
   BEGIN
     PERFORM public.multi_day_seat_final_v1(ev,x.player_id,tab,7,0,gen_random_uuid());
     RAISE EXCEPTION 'stale seed accepted';
   EXCEPTION WHEN serialization_failure THEN
     IF SQLERRM<>'multi_day_final_seed_stale' THEN RAISE; END IF;
   END;
 END IF;
 r:=public.multi_day_seat_final_v1(ev,x.player_id,tab,7,rev,req);
 IF r->>'state' IS DISTINCT FROM 'SEATED' OR public.multi_day_seat_final_v1(ev,x.player_id,tab,7,rev,req)->>'idempotent' IS DISTINCT FROM 'true'
 THEN RAISE EXCEPTION 'final seat'; END IF;
 RESET ROLE;
 SELECT jsonb_build_object('seat','current','tableNumber',t.table_number,'seatNumber',7)
 INTO STRICT ticket FROM public.tournament_tables t WHERE t.id=tab;
 PERFORM pg_temp.check_final(x.id,ticket);
 IF mode_name='payout' THEN
   SET LOCAL ROLE authenticated;
   r:=public.multi_day_seat_final_v1(ev,second_guest,tab,6,0,gen_random_uuid());
   IF r->>'state' IS DISTINCT FROM 'SEATED' THEN RAISE EXCEPTION 'second final seat'; END IF;
   RESET ROLE;
   RETURN;
 END IF;
 IF multi THEN
   PERFORM pg_temp.check_final(second_reg,ticket);
   SET LOCAL ROLE authenticated;
   r:=public.multi_day_correct_final_seed_v1(ev,x.player_id,seed+100,rev,'TEST after seat','TEST-02',held);
   IF (r @> '{"state":"OWNER_APPROVED_HELD","liveStackChanged":false,"deltaChips":100}') IS NOT TRUE
     OR public.multi_day_correct_final_seed_v1(ev,x.player_id,seed+100,rev,'TEST after seat','TEST-02',held)->>'idempotent' IS DISTINCT FROM 'true'
   THEN RAISE EXCEPTION 'live stack correction was not held'; END IF;
   RESET ROLE;
   IF (SELECT count(*) FROM public.multi_day_final_stack_revisions_v1 WHERE participation_id=part)<>1
     OR (SELECT count(*) FROM public.multi_day_final_adjustments_v1 WHERE participation_id=part)<>1
     OR (SELECT count(*) FROM public.cashier_buyin_movements WHERE registration_id=second_reg)<>1
   THEN RAISE EXCEPTION 'unexpected revision, adjustment or payment count'; END IF;
   PERFORM pg_temp.check_final(second_reg,ticket);
 END IF;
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
 ticket:=jsonb_build_object('seat','current','tableNumber',dst.table_number,'seatNumber',5);
 PERFORM pg_temp.check_final(x.id,ticket);
 IF multi THEN PERFORM pg_temp.check_final(second_reg,ticket); END IF;
 IF (SELECT count(*) FROM public.tournament_seats WHERE tournament_id=fin AND is_active AND chip_count=seed)<>1
 OR (SELECT count(*) FROM public.multi_day_final_seatings_v1 m JOIN public.seat_draw_receipts d ON d.id=m.receipt_id
   WHERE m.entry_id=src.entry AND m.seed_stack=seed AND m.seed_revision=rev AND d.seat_number=7 AND d.cancelled_at IS NOT NULL)<>1
 THEN RAISE EXCEPTION 'stale seat or seed changed'; END IF;
 IF multi THEN
   PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
   SET LOCAL ROLE service_role;
   r:=public.assistant_register_confirm(x.club_id,111,81,q);
   RESET ROLE;
   IF r->>'reference' IS DISTINCT FROM (SELECT reference_code FROM public.tournament_registrations WHERE id=second_reg)
     OR r->>'status' IS DISTINCT FROM 'confirmed'
   THEN RAISE EXCEPTION 'paid receipt lost after flight closure'; END IF;
   PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',x.owner_id)::text,true);
   -- Same synthetic window as the two retained browser snapshots.
   SELECT report INTO STRICT prior FROM public.assistant_owner_support_days
     WHERE club_id=x.club_id AND business_day=current_date AND revision=2;
   INSERT INTO public.assistant_owner_support_days(club_id,business_day,revision,report)
   VALUES(x.club_id,current_date,3,jsonb_build_object('start',now()-interval '1 hour',
     'endExclusive',now()+interval '1 hour','timezone','Asia/Ho_Chi_Minh','revision',3))
   RETURNING report->'registrations' INTO summary;
   SET LOCAL ROLE authenticated;
   r:=public.assistant_owner_support(x.club_id,current_date);
   RESET ROLE;
   IF r->'registrations' IS DISTINCT FROM summary
   OR (SELECT report FROM public.assistant_owner_support_days
     WHERE club_id=x.club_id AND business_day=current_date AND revision=2) IS DISTINCT FROM prior
   OR jsonb_array_length(summary->'players') IS DISTINCT FROM 1
   OR jsonb_array_length(summary->'created') IS DISTINCT FROM 2
   OR (summary->'created' @> jsonb_build_array(x.id,second_reg)) IS NOT TRUE
   OR summary->'bot' IS DISTINCT FROM jsonb_build_array(second_reg)
   OR summary->'reentries' IS DISTINCT FROM '[]'::jsonb
   OR jsonb_array_length(summary->'paid') IS DISTINCT FROM 2
   OR (summary->'paid' @> jsonb_build_array(x.id,second_reg)) IS NOT TRUE
   OR summary#>'{seatCheck,botPaid}' IS DISTINCT FROM jsonb_build_array(second_reg)
   OR summary#>'{seatCheck,states}' IS DISTINCT FROM jsonb_build_object(x.id::text,'closed',second_reg::text,'closed')
   OR summary->'movements' IS DISTINCT FROM (SELECT jsonb_agg(id ORDER BY id)
     FROM public.cashier_buyin_movements WHERE registration_id IN (x.id,second_reg))
   THEN RAISE EXCEPTION 'owner multi-flight attribution mismatch %, %, %, %',
     jsonb_array_length(summary->'players'),jsonb_array_length(summary->'created'),
     jsonb_array_length(summary->'bot'),jsonb_array_length(summary->'paid'); END IF;
 END IF;
 UPDATE public.seat_draw_receipts SET cancelled_at=now(),status='cancelled' WHERE entry_id=src.entry AND cancelled_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'missing receipt'; END IF;
 PERFORM pg_temp.check_final(x.id,NULL);
 IF multi THEN PERFORM pg_temp.check_final(second_reg,NULL); END IF;
END $$;
\if :{?final_payout}
SELECT pg_temp.final_journey('payout');
\i tests/assistant/final-payout.pg17.sql
-- Keep the unpaid finalization only for two local sessions testing simultaneous requests.
COMMIT;
\else
SAVEPOINT start_flight;
SELECT pg_temp.final_journey('single');
SELECT 'PASS final customer, native end, seal, close, qualification, seating, replay, move, gate and stale receipt';
ROLLBACK TO start_flight;
SELECT pg_temp.final_journey('SELECT_LARGEST');
SELECT 'PASS two paid flights, largest, nonselected bag, pre-seat correction, stale rejection, held adjustment, both tickets and Owner attribution';
ROLLBACK TO start_flight;
SELECT pg_temp.final_journey('SUM_STACKS');
SELECT 'PASS two paid flights, sum, pre-seat correction, stale rejection, held adjustment, both tickets and Owner attribution';
ROLLBACK TO start_flight;
\if :{?retain_race}
SELECT pg_temp.final_journey('race');
COMMIT;
\else
ROLLBACK;
\endif
\endif
