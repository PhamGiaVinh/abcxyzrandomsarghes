-- CRITICAL / HOLD. Quiesce immediate move intake before this exact restoration.
-- Existing destination entries, seats, receipts and history remain untouched.
-- Restoring the prior body restores its demonstrated move failure; it does not
-- undo committed moves. Use only within an approved recovery scope.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $patch$
DECLARE target regprocedure:='public.move_player_seat_v2(uuid,uuid,integer,bigint,bigint,uuid)'::regprocedure;
 definition text:=replace(pg_get_functiondef(target),chr(13),'');
 before_metadata jsonb; parent_hash text; expected_hash text;
 anchor text:='SET table_id=v_destination_table.game_table_id,seat_id=v_new_seat_id,seat_number=p_to_seat_number,';
 replacement text:='SET seat_id=v_new_seat_id,seat_number=p_to_seat_number,';
BEGIN
 SELECT md5(replace(p.prosrc,chr(13),'')),to_jsonb(p)-'prosrc'
 INTO STRICT parent_hash,before_metadata FROM pg_proc p WHERE p.oid=target;
 expected_hash:=CASE parent_hash
   WHEN 'd1bf16c886d6bcf13c1baffa1d1e15de' THEN 'ff4dfb830a158cc916a520891841c80c'
   WHEN '0043f493b3703517c73b3d80a7335fb0' THEN 'a81edc8323c633f170994dc99ffe39c2'
 END;
 IF current_user<>'postgres' OR expected_hash IS NULL
 OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=target
   AND p.proowner='postgres'::regrole AND p.prosecdef AND p.provolatile='v'
   AND p.proconfig=ARRAY['search_path=""']::text[])
 OR has_function_privilege('anon',target,'EXECUTE')
 OR has_function_privilege('service_role',target,'EXECUTE')
 OR NOT has_function_privilege('authenticated',target,'EXECUTE') THEN
   RAISE EXCEPTION 'floor_move_physical_entry_recovery_drift';
 END IF;
 IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN
   RAISE EXCEPTION 'floor_move_physical_entry_recovery_anchor_not_unique';
 END IF;
 EXECUTE replace(definition,anchor,replacement);
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=target
   AND md5(replace(p.prosrc,chr(13),''))=expected_hash
   AND to_jsonb(p)-'prosrc'=before_metadata) THEN
   RAISE EXCEPTION 'floor_move_physical_entry_recovery_postcondition';
 END IF;
END $patch$;
COMMIT;
