-- Native regression on the existing owned AB fixture only. Caller must wrap
-- forward migration + this file + recovery assertions in BEGIN ... ROLLBACK.
-- No fixture account, payment, production flag or migration receipt is created.
DO $context$ BEGIN
 IF current_database()<>'vinpoker_v09_forecast_20261209ab'
 OR current_setting('vinpoker.floor_move_entry_test',true)IS DISTINCT FROM'owned-v1'
 OR (SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database())
   IS DISTINCT FROM'vinpoker-owned-v09-forecast-app-20261209' THEN
   RAISE EXCEPTION 'floor_move_entry_test_requires_owned_rollback';
 END IF;
END $context$;
INSERT INTO public.game_tables(id,club_id,table_name,table_number,table_type,status,operational_status)
VALUES('cc000000-0000-4000-8000-000000000001','af8ee4a3-1b26-47ff-8782-df855f4b3dbe',
 'TEST rollback canonical move',91,'tournament','inactive','available');
SELECT set_config('request.jwt.claim.sub','4311e0bf-47a3-4af3-8816-bba6e61cd005',true);
SELECT set_config('request.jwt.claims','{"role":"authenticated","sub":"4311e0bf-47a3-4af3-8816-bba6e61cd005"}',true);
DO $test$
DECLARE r jsonb; first_result jsonb; src record; dst record; foreign_table record;
 request_id uuid:=gen_random_uuid(); money_before text; registrations_before text;
 receipts_before bigint; histories_before bigint; outbox_before bigint;
BEGIN
 SELECT md5(jsonb_agg(to_jsonb(x)ORDER BY id)::text)INTO money_before FROM public.cashier_buyin_movements x;
 SELECT md5(jsonb_agg(to_jsonb(x)ORDER BY id)::text)INTO registrations_before FROM public.tournament_registrations x;
 SELECT count(*)INTO receipts_before FROM public.seat_draw_receipts;
 SELECT count(*)INTO histories_before FROM public.seat_assignment_history;
 SELECT count(*)INTO outbox_before FROM private.registration_notice_outbox_v1;
 EXECUTE 'SET LOCAL ROLE authenticated';
 r:=public.floor_open_tournament_table_v3('bdfa4455-37e3-4f1a-be8c-d5b0c129fdcc',
   'cc000000-0000-4000-8000-000000000001','manual',gen_random_uuid());
 IF r->>'ok'IS DISTINCT FROM'true'THEN RAISE EXCEPTION 'floor_move_test_open_failed: %',r;END IF;
 EXECUTE 'RESET ROLE';
 SELECT s.entry_id,s.tournament_table_id,s.table_session_id,ts.revision,ts.control_epoch
 INTO STRICT src FROM public.tournament_seats s JOIN public.table_sessions ts ON ts.id=s.table_session_id
 WHERE s.entry_id='60a85af1-6158-4979-ad84-35b616cc6c4d'AND s.is_active AND s.chip_count=20000;
 SELECT tt.id,tt.table_session_id,ts.revision,ts.control_epoch INTO STRICT dst
 FROM public.tournament_tables tt JOIN public.table_sessions ts ON ts.id=tt.table_session_id
 WHERE tt.tournament_id='bdfa4455-37e3-4f1a-be8c-d5b0c129fdcc'
   AND tt.game_table_id='cc000000-0000-4000-8000-000000000001'AND tt.status='active';
 SELECT tt.id,tt.table_session_id,ts.revision,ts.control_epoch,cl.owner_id INTO STRICT foreign_table
 FROM public.tournament_tables tt JOIN public.table_sessions ts ON ts.id=tt.table_session_id
 JOIN public.tournaments t ON t.id=tt.tournament_id JOIN public.clubs cl ON cl.id=t.club_id
 WHERE tt.id='e49a47be-f62d-4e03-ba39-a36798146330'
   AND t.club_id<>'af8ee4a3-1b26-47ff-8782-df855f4b3dbe'AND ts.closed_at IS NULL;
 -- A real owner of another fixture club cannot operate this entry.
 PERFORM set_config('request.jwt.claim.sub',foreign_table.owner_id::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',foreign_table.owner_id)::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 r:=public.move_player_seat_v5(src.entry_id,src.tournament_table_id,src.table_session_id,dst.id,dst.table_session_id,1,
   src.revision,dst.revision,src.control_epoch,dst.control_epoch,'TEST rollback move',gen_random_uuid());
 IF r->>'error'IS DISTINCT FROM'actor_not_allowed'THEN RAISE EXCEPTION 'floor_move_test_foreign_actor_accepted: %',r;END IF;
 EXECUTE 'RESET ROLE';
 PERFORM set_config('request.jwt.claim.sub','4311e0bf-47a3-4af3-8816-bba6e61cd005',true);
 PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"4311e0bf-47a3-4af3-8816-bba6e61cd005"}',true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 r:=public.move_player_seat_v5(src.entry_id,src.tournament_table_id,src.table_session_id,dst.id,dst.table_session_id,1,
   src.revision,dst.revision,src.control_epoch+1,dst.control_epoch,'TEST rollback move',gen_random_uuid());
 IF r->>'error'IS DISTINCT FROM'STALE_CONTROL_EPOCH'THEN RAISE EXCEPTION 'floor_move_test_stale_epoch_accepted: %',r;END IF;
 r:=public.move_player_seat_v5(src.entry_id,src.tournament_table_id,src.table_session_id,dst.id,dst.table_session_id,1,
   src.revision+1,dst.revision,src.control_epoch,dst.control_epoch,'TEST rollback move',gen_random_uuid());
 IF r->>'error'IS DISTINCT FROM'STALE_STATE'THEN RAISE EXCEPTION 'floor_move_test_stale_revision_accepted: %',r;END IF;
 r:=public.move_player_seat_v5(src.entry_id,src.tournament_table_id,src.table_session_id,foreign_table.id,foreign_table.table_session_id,1,
   src.revision,foreign_table.revision,src.control_epoch,foreign_table.control_epoch,'TEST rollback move',gen_random_uuid());
 IF r->>'ok'IS DISTINCT FROM'false'THEN RAISE EXCEPTION 'floor_move_test_foreign_destination_accepted: %',r;END IF;
 first_result:=public.move_player_seat_v5(src.entry_id,src.tournament_table_id,src.table_session_id,dst.id,dst.table_session_id,1,
   src.revision,dst.revision,src.control_epoch,dst.control_epoch,'TEST rollback move',request_id);
 IF first_result->>'ok'IS DISTINCT FROM'true'THEN RAISE EXCEPTION 'floor_move_test_not_moved: %',first_result;END IF;
 FOR i IN 1..20 LOOP
   r:=public.move_player_seat_v5(src.entry_id,src.tournament_table_id,src.table_session_id,dst.id,dst.table_session_id,1,
     src.revision,dst.revision,src.control_epoch,dst.control_epoch,'TEST rollback move',request_id);
   IF r IS DISTINCT FROM first_result THEN RAISE EXCEPTION 'floor_move_test_replay_changed';END IF;
 END LOOP;
 r:=public.move_player_seat_v5(src.entry_id,src.tournament_table_id,src.table_session_id,dst.id,dst.table_session_id,2,
   src.revision,dst.revision,src.control_epoch,dst.control_epoch,'TEST rollback move',request_id);
 IF r->>'error'IS DISTINCT FROM'IDEMPOTENCY_CONFLICT'THEN RAISE EXCEPTION 'floor_move_test_conflict_accepted: %',r;END IF;
 EXECUTE 'RESET ROLE';
 IF NOT EXISTS(SELECT 1 FROM public.tournament_entries e JOIN public.tournament_seats s ON s.id=e.seat_id
   JOIN public.seat_draw_receipts receipt ON receipt.entry_id=e.id AND receipt.seat_id=s.id
   WHERE e.id=src.entry_id AND s.is_active AND e.table_id='cc000000-0000-4000-8000-000000000001'
     AND s.table_id=dst.id AND s.tournament_table_id=dst.id AND s.table_session_id=dst.table_session_id
     AND receipt.table_id=e.table_id AND receipt.status='issued'AND e.current_stack=20000 AND s.chip_count=20000)
 OR (SELECT count(*)FROM public.tournament_seats WHERE entry_id=src.entry_id AND is_active)<>1
 OR (SELECT count(*)FROM public.seat_draw_receipts)<>receipts_before+1
 OR (SELECT count(*)FROM public.seat_assignment_history)<>histories_before+1
 OR (SELECT count(*)FROM private.registration_notice_outbox_v1)<>outbox_before+1
 OR money_before IS DISTINCT FROM(SELECT md5(jsonb_agg(to_jsonb(x)ORDER BY id)::text)FROM public.cashier_buyin_movements x)
 OR registrations_before IS DISTINCT FROM(SELECT md5(jsonb_agg(to_jsonb(x)ORDER BY id)::text)FROM public.tournament_registrations x)
 THEN RAISE EXCEPTION 'floor_move_test_tuple_or_conservation_failed';END IF;
 RAISE NOTICE 'FLOOR_MOVE_ENTRY_NATIVE_PASS: actor,tenant,stale epoch/revision,20 serial retries,nonce conflict,physical/logical/session tuple,chip and money conservation';
END $test$;
