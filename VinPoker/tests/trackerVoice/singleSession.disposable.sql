-- Fresh isolated postgres only. Supply the three pinned pg_get_functiondef definitions
-- in :baseline (sync_tracker_voice_config, reconcile_tracker_voice_floor_config,
-- _tracker_voice_assignment_context). External identity predicates are fixtures.
\set ON_ERROR_STOP on
CREATE ROLE authenticated;
CREATE ROLE anon;
CREATE ROLE service_role;
CREATE SCHEMA floor_private;
CREATE SCHEMA auth;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$SELECT '{"role":"service_role"}'::jsonb$$;
CREATE FUNCTION public.is_club_floor(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$SELECT $1='00000000-0000-0000-0000-000000000002'::uuid$$;
CREATE FUNCTION public.is_club_admin(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$SELECT false$$;
CREATE FUNCTION floor_private.floor_table_v3_assert_tracker_context(uuid,uuid,uuid,bigint) RETURNS boolean LANGUAGE sql AS $$SELECT true$$;
CREATE TABLE clubs(id uuid,owner_id uuid);
CREATE TABLE tournaments(id uuid,club_id uuid,name text);
CREATE TABLE tournament_tables(id uuid,game_table_id uuid,table_session_id uuid,tournament_id uuid,status text,table_name text);
CREATE TABLE table_sessions(id uuid,club_id uuid,game_table_id uuid,tournament_id uuid,control_mode text,control_epoch bigint,closed_at timestamptz,session_type text);
CREATE TABLE app_settings(key text,value jsonb);
CREATE TABLE dealers(id uuid,club_id uuid,status text,user_id uuid,deleted_at timestamptz);
CREATE TABLE dealer_assignments(id uuid,table_session_id uuid,table_id uuid,dealer_id uuid,club_id uuid,status text,released_at timestamptz,attendance_id uuid);
CREATE TABLE dealer_attendance(id uuid,dealer_id uuid,status text,check_out_time timestamptz,current_state text);
CREATE TABLE tracker_voice_configs(club_id uuid,tournament_id uuid,tournament_table_id uuid,physical_table_id uuid,table_session_id uuid,
 control_epoch bigint,enabled boolean,configured_mode text,provider_model text,spoken_amount_unit int,amount_unit_confirmed boolean,
 server_auto_allowed boolean,auto_turn_order_compatible boolean,correction_state text,auto_capability_version text,updated_at timestamptz,
 UNIQUE(tournament_id,tournament_table_id));
\i :baseline
REVOKE EXECUTE ON FUNCTION reconcile_tracker_voice_floor_config(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION reconcile_tracker_voice_floor_config(uuid) TO service_role;
\ir ../../supabase/migrations/20270128000360_voice_single_session_floor.sql
DO $test$
DECLARE c uuid:=gen_random_uuid(); t uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
 g uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); owner_id uuid:=gen_random_uuid();
 f uuid:='00000000-0000-0000-0000-000000000002'; outsider uuid:=gen_random_uuid();
BEGIN
 INSERT INTO clubs VALUES(c,owner_id);
 INSERT INTO tournaments VALUES(t,c,'TEST');
 INSERT INTO table_sessions VALUES(s,c,g,t,'tracker',1,null,'tournament');
 INSERT INTO tournament_tables VALUES(b,g,s,t,'active','TEST');
 INSERT INTO app_settings VALUES('tracker_voice_global_enabled','true'),('tracker_voice_auto_provision_enabled','false');
 INSERT INTO dealers VALUES(d,c,'active',null,null);
 INSERT INTO dealer_attendance VALUES(a,d,'checked_in',null,'assigned');
 INSERT INTO dealer_assignments VALUES(gen_random_uuid(),s,g,d,c,'assigned',null,a);
 PERFORM floor_private.sync_tracker_voice_config(s,true);
 ASSERT NOT EXISTS(SELECT FROM tracker_voice_configs);
 ASSERT NOT has_function_privilege('authenticated','floor_private.sync_single_voice_session(uuid,boolean)','EXECUTE');
 ASSERT NOT (reconcile_tracker_voice_floor_config(gen_random_uuid())->>'ok')::boolean;
 ASSERT (reconcile_tracker_voice_floor_config(s)->>'ok')::boolean;
 ASSERT (reconcile_tracker_voice_floor_config(s)->>'ok')::boolean;
 ASSERT (SELECT count(*) FROM tracker_voice_configs WHERE configured_mode='assist' AND NOT server_auto_allowed)=1;
 ASSERT (_tracker_voice_assignment_context(t,b,owner_id)->>'ok')::boolean;
 ASSERT (_tracker_voice_assignment_context(t,b,f)->>'ok')::boolean;
 ASSERT NOT (_tracker_voice_assignment_context(t,b,outsider)->>'ok')::boolean;
 UPDATE dealers SET user_id=outsider;
 ASSERT (_tracker_voice_assignment_context(t,b,outsider)->>'ok')::boolean;
 UPDATE dealer_attendance SET status='checked_out';
 ASSERT NOT (_tracker_voice_assignment_context(t,b,f)->>'ok')::boolean;
 UPDATE table_sessions SET control_epoch=2;
 ASSERT NOT (_tracker_voice_assignment_context(t,b,owner_id)->>'ok')::boolean;
 DELETE FROM tracker_voice_configs;
 UPDATE dealers SET user_id=null,club_id=gen_random_uuid();
 ASSERT NOT (reconcile_tracker_voice_floor_config(s)->>'ok')::boolean;
 UPDATE dealers SET club_id=c;
 INSERT INTO dealer_assignments SELECT * FROM dealer_assignments;
 ASSERT NOT (reconcile_tracker_voice_floor_config(s)->>'ok')::boolean;
END $test$;
\ir ../../supabase/rollback_voice_single_session_floor.sql
