-- Separate CRITICAL Floor release after canonical move and multi-day relocation.
-- Rollback restores the previous writer only. Hold moves pending reconciliation.
-- No historical rewrite. No changes to lock order, permissions, chip or ticket policy.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
DO $patch$
DECLARE
 fn regprocedure:='public.move_player_seat_v2(uuid,uuid,integer,bigint,bigint,uuid)'::regprocedure;
 before_acl aclitem[]; definition text;
 needle text:='SET table_id=v_destination_table.game_table_id,seat_id=v_new_seat_id,seat_number=p_to_seat_number,';
 replacement text:='SET seat_id=v_new_seat_id,seat_number=p_to_seat_number,';
BEGIN
 SELECT p.proacl,pg_catalog.pg_get_functiondef(fn) INTO before_acl,definition
 FROM pg_catalog.pg_proc p WHERE p.oid=fn AND p.prosecdef AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
 AND p.proconfig=ARRAY['search_path=""']::text[]
 AND pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(replace(p.prosrc,chr(13),''),'UTF8')),'hex')
   ='f05596d60c6d364590f750585fb4c0c9ae0284965064f2a0c4de49e4184ce00f';
 IF NOT FOUND OR length(definition)-length(replace(definition,needle,''))<>length(needle)
 THEN RAISE EXCEPTION 'floor_move_entry_table_definition_drift'; END IF;
 EXECUTE replace(definition,needle,replacement);
 IF NOT EXISTS(SELECT FROM pg_catalog.pg_proc p WHERE p.oid=fn AND p.proacl IS NOT DISTINCT FROM before_acl
   AND p.prosecdef AND pg_catalog.pg_get_userbyid(p.proowner)='postgres' AND p.proconfig=ARRAY['search_path=""']::text[]
   AND pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(replace(p.prosrc,chr(13),''),'UTF8')),'hex')
     ='448627492ca05cf036fd8789e9a2687d0709cb245ea9b1336a5ad064cc124743')
 THEN RAISE EXCEPTION 'floor_move_entry_table_postcondition'; END IF;
END $patch$;
COMMIT;
