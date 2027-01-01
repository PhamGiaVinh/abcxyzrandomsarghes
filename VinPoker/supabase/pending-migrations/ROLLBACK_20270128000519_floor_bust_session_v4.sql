-- Coordinate the client rollback. V3 does not bind a request to a table session.
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP FUNCTION public.floor_bust_player_v4(uuid,uuid,bigint,bigint,integer,uuid,text);
GRANT EXECUTE ON FUNCTION public.floor_bust_player_v3(uuid,bigint,bigint,integer,uuid,text) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
