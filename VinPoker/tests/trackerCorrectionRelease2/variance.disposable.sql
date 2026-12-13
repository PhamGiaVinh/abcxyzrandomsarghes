\set ON_ERROR_STOP on
-- Disposable empty local database only. No production dependencies or credentials.
CREATE SCHEMA floor_private;
CREATE SCHEMA auth;
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$select current_setting('test.actor')::uuid$$;
CREATE FUNCTION public.is_club_tracker(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$select $1='00000000-0000-0000-0000-000000000001'::uuid OR ($1='00000000-0000-0000-0000-000000000002'::uuid AND current_setting('test.dual',true)='yes')$$;
CREATE FUNCTION public.is_club_floor(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$select $1='00000000-0000-0000-0000-000000000002'::uuid$$;
CREATE FUNCTION public.is_club_admin(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$select false$$;
CREATE FUNCTION public.is_club_owner(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$select false$$;
CREATE FUNCTION public.tracker_lock_ttl() RETURNS interval LANGUAGE sql AS $$select interval '60 seconds'$$;
CREATE FUNCTION public.undo_tracker_last_action_v1(uuid,uuid,uuid,uuid,bigint,uuid) RETURNS jsonb LANGUAGE sql AS $$select null::jsonb$$;
CREATE TABLE tournaments(id uuid,club_id uuid,status text);
CREATE TABLE tournament_tables(id uuid,tournament_id uuid,game_table_id uuid,table_session_id uuid,status text);
CREATE TABLE table_sessions(id uuid,tournament_id uuid,game_table_id uuid,control_epoch bigint,closed_at timestamptz,control_mode text);
CREATE TABLE tournament_hands(id uuid,tournament_id uuid,tournament_table_id uuid,table_session_id uuid,status text,is_voided boolean,source_revision bigint,locked_by_user_id uuid,locked_at timestamptz,updated_at timestamptz,community_cards jsonb);
CREATE TABLE tracker_correction_uat_scopes(club_id uuid,tournament_id uuid,tournament_table_id uuid,user_id uuid,capability text,enabled boolean,expires_at timestamptz);
CREATE TABLE dealers(id uuid,user_id uuid,club_id uuid,status text);
CREATE TABLE dealer_assignments(id uuid,dealer_id uuid,attendance_id uuid,table_id uuid,table_session_id uuid,status text,released_at timestamptz);
CREATE TABLE dealer_attendance(id uuid,status text,check_out_time timestamptz);
CREATE TABLE tournament_seats(id uuid,entry_id uuid,tournament_table_id uuid,tournament_id uuid,table_session_id uuid,player_id uuid,entry_number int,seat_number int,is_active boolean,status text,chip_count int);
CREATE TABLE tournament_chip_counts(id uuid,tournament_id uuid,player_id uuid,entry_number int,chip_count int,updated_at timestamptz);
CREATE TABLE tournament_entries(id uuid,tournament_id uuid,player_id uuid,entry_no int,current_stack int,status text,updated_at timestamptz);
CREATE TABLE hand_players(hand_id uuid,hole_cards jsonb);
CREATE TABLE hand_actions(hand_id uuid,street text,player_id uuid,entry_number int,action_order int,action_type text,action_amount int,id uuid DEFAULT gen_random_uuid());
ALTER TABLE tournament_tables ADD COLUMN max_seats int DEFAULT 9;
ALTER TABLE tournament_hands ADD COLUMN button_seat int DEFAULT 1, ADD COLUMN tracker_sb_position int, ADD COLUMN tracker_bb_position int;
ALTER TABLE hand_players ADD COLUMN player_id uuid, ADD COLUMN starting_stack integer, ADD COLUMN entry_number int, ADD COLUMN seat_number int;
\ir ../../supabase/migrations/20270128000357_tracker_open_edit.sql
\ir ../../supabase/migrations/20270128000359_tracker_batch_repair.sql
CREATE FUNCTION public.update_community_cards(uuid,jsonb,uuid) RETURNS jsonb LANGUAGE sql AS $f$
 UPDATE public.tournament_hands SET community_cards=$2 WHERE id=$1;SELECT '{"status":"success"}'::jsonb
$f$;
CREATE TABLE audit_logs(club_id uuid,actor_id uuid,action text,entity_type text,entity_id uuid,payload jsonb);
\ir ../../supabase/rollback_tracker_session_undo.sql
\ir ../../supabase/migrations/20270128000353_tracker_session_undo.sql
\ir ../../supabase/migrations/20270128000354_tracker_recount.sql
\ir ../../supabase/migrations/20270128000355_tracker_handoff.sql
\ir ../../supabase/migrations/20270128000356_tracker_board.sql
-- Contract stubs only for inherited routines. Exercise catalog anchors, ACLs and session checks.
ALTER TABLE tournament_hands ADD COLUMN hand_number int DEFAULT 1, ADD COLUMN created_at timestamptz DEFAULT now();
CREATE TABLE tournament_payout_runs(tournament_id uuid);
CREATE FUNCTION public.commit_tournament_settlement_outcome(p_hand_id uuid,p_actor_user_id uuid,bigint,text,bigint,text,text,text,jsonb,jsonb,jsonb,jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE v_tournament public.tournaments;
BEGIN
 -- service_role_only tracker_blind_correction_requires_frozen_posts stale_entry_stack stale_source_revision
 IF NOT (public.is_club_owner(p_actor_user_id, v_tournament.club_id)
    OR public.is_club_admin(p_actor_user_id, v_tournament.club_id)) THEN RAISE EXCEPTION 'actor_not_authorized'; END IF;
 RETURN '{}'::jsonb;
END $$;
CREATE FUNCTION public.commit_tracker_hand_correction_outcome(p_hand_id uuid,p_actor_user_id uuid,bigint,text,bigint,text,text,text,jsonb,jsonb,jsonb,jsonb,text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
 -- service_role_only
 RETURN public.commit_tournament_settlement_outcome($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12);
END $$;
CREATE FUNCTION public.resolve_tracker_correction_intent_v1(p_hand_id uuid,uuid,p_actor_user_id uuid,text,bigint,text,text,text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE club uuid;
BEGIN
 -- service_role_only
 IF (public.is_club_owner(p_actor_user_id,club) OR public.is_club_admin(p_actor_user_id,club)) IS NOT TRUE THEN RAISE EXCEPTION 'actor_not_authorized'; END IF;
 RETURN '{}'::jsonb;
END $$;
\ir ../../supabase/migrations/20270128000358_tracker_history.sql

DO $$
DECLARE
 t uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
 h uuid:=gen_random_uuid(); g uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); d uuid:=gen_random_uuid();
 tracker uuid:='00000000-0000-0000-0000-000000000001'; f uuid:='00000000-0000-0000-0000-000000000002';
 k uuid:=gen_random_uuid(); counts jsonb; result jsonb;
BEGIN
 INSERT INTO tournaments VALUES(t,c,'live');
 INSERT INTO tournament_tables VALUES(b,t,g,s,'active');
 INSERT INTO table_sessions VALUES(s,t,g,1,null,'tracker');
 INSERT INTO tournament_hands VALUES(h,t,b,s,'in_progress',false,1,tracker,now());
 INSERT INTO dealers VALUES(d,tracker,c,'active');
 INSERT INTO dealer_assignments VALUES(d,d,d,g,s,'assigned',null);
 INSERT INTO dealer_attendance VALUES(d,'checked_in',null);
 PERFORM set_config('test.actor',tracker::text,true);
 ASSERT NOT variance_history_access(t,h);
 ASSERT NOT has_function_privilege('authenticated','public.variance_history_commit(uuid,uuid,bigint,text,bigint,text,text,text,jsonb,jsonb,jsonb,jsonb,text,bigint)','EXECUTE');
 UPDATE tournament_hands SET status='completed';
 ASSERT variance_history_access(t,h);
 BEGIN
   PERFORM variance_history_commit(h,tracker,1,'a',1,'b','c','d','{}','{}','[]','[]','reason',2);
   RAISE EXCEPTION 'stale_epoch_accepted';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='actor_not_authorized'; END;
 ASSERT variance_history_commit(h,tracker,1,'a',1,'b','c','d','{}','{}','[]','[]','reason',1)='{}'::jsonb;
 ASSERT NOT variance_history_access(gen_random_uuid(),h);
 ASSERT NOT floor_private.variance_history_allowed(gen_random_uuid(),h);
 INSERT INTO tournament_hands(id,tournament_id,tournament_table_id,table_session_id,status,is_voided,hand_number)
 VALUES(gen_random_uuid(),t,b,s,'completed',false,2);
 ASSERT variance_history_access(t,h);
 UPDATE tournament_hands SET table_session_id=gen_random_uuid() WHERE hand_number=2;
 ASSERT NOT variance_history_access(t,h);
 DELETE FROM tournament_hands WHERE hand_number=2;
 INSERT INTO tournament_payout_runs VALUES(t);
 ASSERT NOT variance_history_access(t,h);
 DELETE FROM tournament_payout_runs;
 UPDATE tournament_hands SET status='in_progress';
 ASSERT (_tracker_correction_uat_context(t,b,h,'undo_open_hand')->>'ok')::boolean;
 UPDATE tournament_hands SET community_cards='["As","Kd","Qc"]';
 INSERT INTO hand_actions VALUES(h,'flop');
 BEGIN
 PERFORM variance_board(t,b,s,1,h,k,1,'["As","Kd","Qc"]','[]');
 RAISE EXCEPTION 'undo skipped betting';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='undo_actions_first';END;
 DELETE FROM hand_actions;
 result:=variance_board(t,b,s,1,h,k,1,'["As","Kd","Qc"]','[]');
 ASSERT variance_board(t,b,s,1,h,k,1,'["As","Kd","Qc"]','[]')=result;
 ASSERT (SELECT community_cards FROM tournament_hands)='[]'::jsonb;
 INSERT INTO hand_actions VALUES(h,'preflop',p,1,3,'raise',400),(h,'preflop',p,1,4,'call',400);
 BEGIN
   PERFORM variance_open_batch(tracker,k,h,b,s,1,1,'{"order":3,"board":[],"changes":[{"order":3,"type":"raise","amount":500},{"order":9,"type":"call","amount":500}]}');
   RAISE EXCEPTION 'invalid second edit accepted';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='stale_batch'; END;
 ASSERT (SELECT sum(action_amount) FROM hand_actions)=800;
 BEGIN
   result:=variance_open_batch(tracker,k,h,b,s,1,1,'{"order":3,"board":[],"changes":[{"order":3,"type":"raise","amount":500},{"order":4,"type":"call","amount":500}]}');
   ASSERT (SELECT sum(action_amount) FROM hand_actions)=1000;
   ASSERT result=variance_open_batch(tracker,k,h,b,s,1,1,'{"order":3,"board":[],"changes":[{"order":3,"type":"raise","amount":500},{"order":4,"type":"call","amount":500}]}');
   RAISE EXCEPTION 'reset_fixture';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='reset_fixture'; END;
 result:=variance_open_edit(tracker,k,h,b,s,1,1,'{"order":3,"cut":4,"dropped":1,"type":"raise","amount":600,"board":[]}');
 ASSERT (SELECT count(*) FROM hand_actions)=1;
 ASSERT (SELECT action_amount FROM hand_actions)=600;
 ASSERT result=variance_open_edit(tracker,k,h,b,s,1,1,'{"order":3,"cut":4,"dropped":1,"type":"raise","amount":600,"board":[]}');
 UPDATE tournament_hands SET source_revision=2;
 ASSERT variance_resolve_edit(h,k)->>'status'='committed';
 ASSERT variance_resolve_edit(h,h)->>'status'='cancelled';
 BEGIN
   PERFORM variance_open_edit(tracker,h,h,b,s,1,2,'{"order":3,"type":"raise","amount":800,"board":[]}');
   RAISE EXCEPTION 'late_write_accepted';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='edit_cancelled'; END;
 ASSERT (SELECT action_amount FROM hand_actions)=600;
 ASSERT NOT (_tracker_correction_uat_context(t,b,h,'report_wrong_action')->>'ok')::boolean;
 ASSERT NOT (_tracker_correction_uat_context(t,gen_random_uuid(),h,'undo_open_hand')->>'ok')::boolean;
 PERFORM set_config('test.actor',f::text,true);
 ASSERT NOT (_tracker_correction_uat_context(t,b,h,'undo_open_hand')->>'ok')::boolean;
 BEGIN
   PERFORM variance_handoff(h,b,s,1,false,k);
   RAISE EXCEPTION 'unexpected_takeover';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='floor_tracker_required'; END;
 ASSERT (SELECT locked_by_user_id FROM tournament_hands)=tracker;
 PERFORM set_config('test.dual','yes',true);
 PERFORM variance_handoff(h,b,s,1,false,k);
 ASSERT (variance_handoff(h,b,s,1,false,k)->>'duplicate')::boolean;
 PERFORM set_config('test.actor',tracker::text,true);
 ASSERT NOT (_tracker_correction_uat_context(t,b,h,'undo_open_hand')->>'ok')::boolean;
 PERFORM set_config('test.actor',f::text,true);
 ASSERT (_tracker_correction_uat_context(t,b,h,'undo_open_hand')->>'ok')::boolean;
 PERFORM variance_handoff(h,b,s,1,true,gen_random_uuid());
 ASSERT (SELECT locked_by_user_id FROM tournament_hands)=tracker;
 INSERT INTO tournament_seats VALUES(p,p,b,t,s,p,1,1,true,'active',30000);
 INSERT INTO tournament_entries VALUES(p,t,p,1,30000,'seated');
 INSERT INTO tournament_chip_counts VALUES(p,t,p,1,30000);
 counts:=jsonb_build_array(jsonb_build_object('seat',1,'player',p,'entry',1,'old_stack',30000,'new_stack',31000));
 BEGIN
 PERFORM variance_recount(t,b,s,1,k,counts,'break');
 RAISE EXCEPTION 'hand not blocked';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='hand_in_progress'; END;
 UPDATE tournament_hands SET status='completed';
 PERFORM set_config('test.actor',gen_random_uuid()::text,true);
 BEGIN
 PERFORM variance_recount(t,b,s,1,k,counts,'break');
 RAISE EXCEPTION 'not assigned allowed';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='not_assigned'; END;
 PERFORM set_config('test.actor',tracker::text,true);
 BEGIN
 PERFORM variance_recount(t,b,s,1,k,counts||jsonb_set(counts,'{0,seat}','2'),'break');
 RAISE EXCEPTION 'stale not blocked';
 EXCEPTION WHEN no_data_found THEN NULL; END;
 ASSERT (SELECT chip_count FROM tournament_seats)=30000;
 result:=variance_recount(t,b,s,1,k,counts,'break');
 ASSERT (result->>'delta')::integer=1000;
 ASSERT result=variance_recount(t,b,s,1,k,counts,'break');
 ASSERT (SELECT count(*) FROM audit_logs)=5;
 ASSERT (SELECT current_stack FROM tournament_entries)=31000;
 ASSERT (SELECT chip_count FROM tournament_chip_counts)=31000;
END $$;
\ir ../../supabase/rollback_tracker_history.sql
\ir ../../supabase/rollback_tracker_handoff.sql
\ir ../../supabase/rollback_tracker_recount.sql
\ir ../../supabase/rollback_tracker_session_undo.sql
\ir ../../supabase/rollback_tracker_board.sql

\ir ../../supabase/rollback_tracker_open_edit.sql
