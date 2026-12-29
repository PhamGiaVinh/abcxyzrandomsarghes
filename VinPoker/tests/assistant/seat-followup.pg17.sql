-- Local-only regression following the paid TEST player's second move (seat 4).
-- Each branch starts from the same linked player and rolls back independently.
BEGIN;
DO $$ BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname='pg_net') THEN RAISE EXCEPTION 'isolated archive required'; END IF;
END $$;

CREATE FUNCTION pg_temp.check_location(p_entry uuid,p_session uuid,p_seat integer) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE x record; customer jsonb; bot jsonb; targets jsonb; sent bigint:=floor(extract(epoch FROM statement_timestamp()));
BEGIN
 SELECT r.id AS registration,r.club_id,r.player_id,upper(r.reference_code) ref,t.table_number,t.game_table_id,
        c.owner_id,cashier.actor AS staff
 INTO STRICT x FROM public.tournament_entries e
 JOIN public.tournament_registrations r ON r.id=e.registration_id AND r.player_id=e.player_id AND r.tournament_id=e.tournament_id
 JOIN public.tournament_seats s ON s.id=e.seat_id AND s.entry_id=e.id AND s.player_id=r.player_id AND s.is_active
 JOIN public.tournament_tables t ON t.id=s.tournament_table_id AND t.table_session_id=p_session AND t.game_table_id=e.table_id
 JOIN public.table_sessions z ON z.id=p_session AND z.closed_at IS NULL AND z.game_table_id=t.game_table_id AND z.club_id=r.club_id
 JOIN public.seat_draw_receipts d ON d.entry_id=e.id AND d.cancelled_at IS NULL AND d.seat_id=s.id AND d.table_id=e.table_id
 JOIN public.clubs c ON c.id=r.club_id
 JOIN public.assistant_support_cases k ON k.club_id=c.id AND k.chat_id=81
 JOIN public.assistant_staff_outbox cashier ON cashier.case_id=k.id AND cashier.state='accepted'
 WHERE e.id=p_entry AND e.seat_number=p_seat AND s.seat_number=p_seat AND d.seat_number=p_seat
 AND s.table_session_id=p_session AND s.chip_count=20000 AND e.current_stack=20000;
 IF (SELECT count(*) FROM public.tournament_seats WHERE entry_id=p_entry AND is_active)<>1
 OR (SELECT count(*) FROM public.seat_draw_receipts WHERE entry_id=p_entry AND cancelled_at IS NULL)<>1
 OR (SELECT count(*) FROM public.cashier_buyin_movements WHERE registration_id=x.registration)<>1
 THEN RAISE EXCEPTION 'duplicate seat, ticket or payment'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',x.player_id)::text,true);
 SET LOCAL ROLE authenticated;
 customer:=public.assistant_my_registration(x.club_id,x.registration);
 RESET ROLE;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 bot:=public.assistant_ticket(x.club_id,111,81,x.ref,sent);
 IF public.assistant_ticket(x.club_id,111,82,x.ref,sent) IS NOT NULL THEN RAISE EXCEPTION 'foreign chat'; END IF;
 RESET ROLE;
 IF bot IS DISTINCT FROM customer OR (customer @> jsonb_build_object('seat','current','payment','confirmed',
     'collection','matched','tableNumber',x.table_number,'seatNumber',p_seat)) IS NOT TRUE
 THEN RAISE EXCEPTION 'assistant failed current seat % %',p_seat,customer; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',x.staff)::text,true);
 SET LOCAL ROLE authenticated;
 targets:=public.fnb_list_link_targets(x.club_id);
 RESET ROLE;
 IF (SELECT count(*) FROM jsonb_array_elements(targets->'players') p WHERE p->>'player_id'=x.player_id::text)<>1
 OR NOT EXISTS(SELECT FROM jsonb_array_elements(targets->'players') p WHERE p->>'player_id'=x.player_id::text
   AND p->>'table_id'=x.game_table_id::text AND p->>'table_session_id'=p_session::text
   AND p->>'seat_number'=p_seat::text AND p->>'entry_id'=p_entry::text)
 THEN RAISE EXCEPTION 'cashier picker mismatch after move'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',x.owner_id)::text,true);
END $$;

CREATE FUNCTION pg_temp.relocation(kind text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE src record; dst record; req uuid:=gen_random_uuid(); r jsonb; replay jsonb; plan jsonb;
 sb integer; bb integer; hand uuid; finish jsonb; receipt jsonb; target integer:=5; prior uuid; hist integer;
BEGIN
 SELECT t.id,t.tournament_id tour,t.table_session_id sid,z.revision,z.control_epoch epoch,e.id entry,c.owner_id actor
 INTO STRICT src FROM public.tournament_entries e JOIN public.tournament_seats s ON s.id=e.seat_id
 JOIN public.tournament_tables t ON t.id=s.tournament_table_id JOIN public.table_sessions z ON z.id=t.table_session_id
 JOIN public.clubs c ON c.id=z.club_id WHERE s.is_active AND s.seat_number=4;
 SELECT t.id,t.table_session_id sid,z.revision,z.control_epoch epoch INTO STRICT dst FROM public.tournament_tables t
 JOIN public.table_sessions z ON z.id=t.table_session_id WHERE t.tournament_id=src.tour AND t.id<>src.id AND z.closed_at IS NULL;
 PERFORM pg_temp.check_location(src.entry,src.sid,4);
 SELECT id INTO STRICT prior FROM public.seat_draw_receipts WHERE entry_id=src.entry AND cancelled_at IS NULL;
 SELECT count(*) INTO hist FROM public.seat_assignment_history WHERE entry_id=src.entry;
 FOR n IN 1..2 LOOP
   SELECT control_epoch INTO dst.epoch FROM public.table_sessions WHERE id=dst.sid;
   r:=public.set_tracker_table_roster_seat_v2(src.tour,dst.id,dst.sid,dst.epoch,gen_random_uuid(),n,'TEST seat '||n,20000);
   IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'setup roster %',r; END IF;
 END LOOP;
 IF kind<>'immediate' THEN
   SELECT revision,control_epoch INTO dst.revision,dst.epoch FROM public.table_sessions WHERE id=dst.sid;
   SET LOCAL ROLE authenticated;
   r:=public.floor_request_table_control_mode_v4(dst.id,dst.sid,'tracker',dst.revision,dst.epoch,gen_random_uuid());
   RESET ROLE;
   IF NOT EXISTS(SELECT FROM public.table_sessions WHERE id=dst.sid AND control_mode='tracker')
   THEN RAISE EXCEPTION 'tracker mode %',r; END IF;
   SELECT control_epoch INTO dst.epoch FROM public.table_sessions WHERE id=dst.sid;
   SET LOCAL ROLE authenticated;
   r:=public.start_tracker_hand_v3(src.tour,dst.id,dst.sid,dst.epoch,1,now(),src.actor,1);
   RESET ROLE;
   IF r->>'status' IS DISTINCT FROM 'success' THEN RAISE EXCEPTION 'start hand %',r; END IF;
   hand:=(r->>'hand_id')::uuid;
   SELECT tracker_small_blind,tracker_big_blind INTO STRICT sb,bb FROM public.tournament_hands WHERE id=hand;
   IF (sb>0 AND bb>=sb AND bb<20000) IS NOT TRUE THEN RAISE EXCEPTION 'unexpected blind level'; END IF;
 END IF;
 SELECT revision,control_epoch INTO src.revision,src.epoch FROM public.table_sessions WHERE id=src.sid;
 SELECT revision,control_epoch INTO dst.revision,dst.epoch FROM public.table_sessions WHERE id=dst.sid;
 SET LOCAL ROLE authenticated;
 IF kind='move' THEN
   r:=public.move_player_seat_v5(src.entry,src.id,src.sid,dst.id,dst.sid,target,src.revision,dst.revision,
     src.epoch,dst.epoch,'TEST after hand',req);
   replay:=public.move_player_seat_v5(src.entry,src.id,src.sid,dst.id,dst.sid,target,src.revision,dst.revision,
     src.epoch,dst.epoch,'TEST after hand',req);
   IF r->>'queued' IS DISTINCT FROM 'true' OR r ? 'receipt_code' THEN RAISE EXCEPTION 'queue %',r; END IF;
 ELSE
   plan:=public.floor_plan_break_table_v1(src.id,src.revision,'fill_lowest_table');
   IF plan->>'complete' IS DISTINCT FROM 'true' OR jsonb_array_length(plan->'moves')<>1
   THEN RAISE EXCEPTION 'break plan %',plan; END IF;
   target:=(plan#>>'{moves,0,destination_seat_number}')::integer;
   r:=public.floor_break_table_v5(src.id,src.revision,req,'fill_lowest_table',plan->>'plan_hash');
   replay:=public.floor_break_table_v5(src.id,src.revision,req,'fill_lowest_table',plan->>'plan_hash');
   IF r->>'ok' IS DISTINCT FROM 'true' OR (r->>'closed')::boolean IS DISTINCT FROM (kind='immediate')
   THEN RAISE EXCEPTION 'break %',r; END IF;
 END IF;
 RESET ROLE;
 IF r IS DISTINCT FROM replay THEN RAISE EXCEPTION 'changed replay'; END IF;
 IF hand IS NOT NULL THEN
   IF NOT EXISTS(SELECT FROM public.floor_pending_tracker_moves WHERE entry_id=src.entry AND status='pending')
   OR NOT EXISTS(SELECT FROM public.seat_draw_receipts WHERE id=prior AND cancelled_at IS NULL)
   THEN RAISE EXCEPTION 'premature transfer'; END IF;
   PERFORM pg_temp.check_location(src.entry,src.sid,4);
   SELECT jsonb_build_object('actor_id',src.actor,'request_id',gen_random_uuid(),
     'tournament_id',src.tour,'tournament_table_id',dst.id,'hand_id',hand,'table_session_id',dst.sid,
     'control_epoch',dst.epoch,'source_revision',h.source_revision,
     'payload',jsonb_build_object('hand_time',now(),'players',(SELECT jsonb_agg(jsonb_build_object(
       'player_id',hp.player_id,'entry_number',hp.entry_number,'seat_number',hp.seat_number,
       'starting_stack',hp.starting_stack,'ending_stack',hp.starting_stack+CASE hp.seat_number WHEN 1 THEN -sb ELSE sb END,
       'is_eliminated',false)) FROM public.hand_players hp WHERE hp.hand_id=hand),
       'actions',(SELECT jsonb_agg(jsonb_build_object('player_id',hp.player_id,'entry_number',hp.entry_number,
         'street','preflop','action_type',a.kind,'action_amount',a.amount,'action_order',a.seq) ORDER BY a.seq)
         FROM (VALUES(1,1,'post_sb',sb),(2,2,'post_bb',bb),(3,1,'fold',0)) a(seq,seat,kind,amount)
         JOIN public.hand_players hp ON hp.hand_id=hand AND hp.seat_number=a.seat),
       'side_pots',jsonb_build_array(jsonb_build_object('amount',2*sb,'eligible_player_ids',
         (SELECT jsonb_build_array(hp.player_id) FROM public.hand_players hp WHERE hp.hand_id=hand AND hp.seat_number=2))),
       'community_cards','[]'::jsonb,'pot_size',2*sb))
   INTO STRICT finish FROM public.tournament_hands h WHERE h.id=hand;
   SET LOCAL ROLE authenticated;
   receipt:=public.record_tracker_manual_hand_v1(finish);
   IF receipt->>'ok' IS DISTINCT FROM 'true' OR public.record_tracker_manual_hand_v1(finish) IS DISTINCT FROM receipt
   THEN RAISE EXCEPTION 'finish replay %',receipt; END IF;
   RESET ROLE;
   IF NOT EXISTS(SELECT FROM public.floor_pending_tracker_moves WHERE entry_id=src.entry AND status='applied')
   THEN RAISE EXCEPTION 'move unresolved after finish'; END IF;
   IF (SELECT count(*) FROM public.tournament_seats WHERE tournament_table_id=dst.id AND is_active
       AND ((seat_number=1 AND chip_count=20000-sb) OR (seat_number=2 AND chip_count=20000+sb)))<>2
   THEN RAISE EXCEPTION 'blind settlement changed on replay'; END IF;
 END IF;
 SET CONSTRAINTS ALL IMMEDIATE;
 PERFORM pg_temp.check_location(src.entry,dst.sid,target);
 IF NOT EXISTS(SELECT FROM public.seat_draw_receipts WHERE id=prior AND cancelled_at IS NOT NULL)
 OR (SELECT count(*) FROM public.seat_assignment_history WHERE entry_id=src.entry)<>hist+1
 OR (SELECT sum(chip_count) FROM public.tournament_seats WHERE tournament_id=src.tour AND is_active) IS DISTINCT FROM 60000
 OR (kind<>'move' AND NOT EXISTS(SELECT FROM public.table_sessions WHERE id=src.sid AND closed_at IS NOT NULL))
 THEN RAISE EXCEPTION 'ticket, audit, stack or close mismatch %',kind; END IF;
END $$;

SAVEPOINT before_move;
SELECT pg_temp.relocation('immediate');
SELECT 'PASS immediate break, paid linked seat, cashier and superseded ticket';
ROLLBACK TO before_move;
SELECT pg_temp.relocation('move');
SELECT 'PASS deferred move, pending location, public hand finish, replay and updated player and F&B seat';
ROLLBACK TO before_move;
SELECT pg_temp.relocation('break');
SELECT 'PASS deferred break, pending location, terminal hand, seat proof and closed source';
ROLLBACK;
