-- CRITICAL / HOLD. Read correction only; no row, grant or history changes.
-- One visible generation per player; canonical entries override legacy chip
-- snapshots. Preserve chip-only legacy generations and their current seat.
-- One SQL snapshot covers the board, public header and result evidence.
-- Conflicting elimination evidence fails closed; existing active-seat uniqueness stays.
-- Recovery: exact guarded body restoration in recovery/; retain all source rows.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $patch$
DECLARE target regprocedure:='public.get_tournament_leaderboard(uuid)'::regprocedure;
 definition text:=replace(pg_get_functiondef(target),chr(13),'');
 old_body text; before_metadata jsonb;
 new_body text:=$reader$
DECLARE result jsonb; v_ambiguous boolean;
BEGIN
 WITH tour AS (
   SELECT t.id,t.status,t.itm_places,t.prize_pool,t.players_remaining,t.average_stack
   FROM public.tournaments t WHERE t.id=p_tournament_id
 ), generation_keys AS (
   SELECT e.player_id,e.entry_no AS entry_number
   FROM public.tournament_entries e JOIN tour t ON t.id=e.tournament_id
   UNION
   SELECT c.player_id,c.entry_number
   FROM public.tournament_chip_counts c JOIN tour t ON t.id=c.tournament_id
 ), facts AS (
   SELECT k.player_id,k.entry_number,e.id AS entry_id,e.status AS entry_status,
     coalesce(e.current_stack,c.chip_count,0) AS chip_count,
     coalesce(p.display_name,k.player_id::text) AS player_name,
     t.status AS tournament_status,seat.is_active AS seat_active,
     seat.table_id,seat.seat_number,coalesce(el.position,0) AS position,
     coalesce(el.prize,0) AS prize,
     coalesce(el.ambiguous,false) AS ambiguous
   FROM generation_keys k CROSS JOIN tour t
   LEFT JOIN public.tournament_entries e ON e.tournament_id=t.id
     AND e.player_id=k.player_id AND e.entry_no=k.entry_number
   LEFT JOIN public.tournament_chip_counts c ON c.tournament_id=t.id
     AND c.player_id=k.player_id AND c.entry_number=k.entry_number
   LEFT JOIN LATERAL (
     SELECT s.table_id,s.seat_number,s.is_active
     FROM public.tournament_seats s
     WHERE s.tournament_id=t.id AND s.player_id=k.player_id
       AND s.entry_number=k.entry_number
       AND (e.id IS NULL OR (s.entry_id=e.id
         AND (e.seat_id IS NULL OR s.id=e.seat_id)))
     ORDER BY s.is_active DESC,s.assigned_at DESC NULLS LAST,s.created_at DESC,s.id
     LIMIT 1
   )seat ON true
   LEFT JOIN LATERAL (
     SELECT min(x.position) AS position,min(coalesce(x.prize,0)) AS prize,
       count(DISTINCT (x.position,coalesce(x.prize,0)))>1 AS ambiguous
     FROM public.tournament_eliminations x
     WHERE x.tournament_id=t.id AND x.player_id=k.player_id
       AND x.entry_number=k.entry_number
   )el ON true
   LEFT JOIN public.profiles p ON p.user_id=k.player_id
 ), effective AS (
   SELECT f.*,
     (f.tournament_status IS DISTINCT FROM 'completed'
       AND f.tournament_status IS DISTINCT FROM 'cancelled'
       AND (f.entry_id IS NULL OR f.entry_status='seated')
       AND coalesce(f.seat_active,false)) AS is_active
   FROM facts f
 ), summary AS (
   SELECT coalesce(bool_or(ambiguous),false) AS ambiguous
   FROM effective
 )
 SELECT pg_catalog.jsonb_build_object(
   'tournament_id',t.id,'players_remaining',t.players_remaining,'itm_places',t.itm_places,
   'average_stack',CASE WHEN t.players_remaining=0 THEN 0 ELSE t.average_stack END,
   'prize_pool',t.prize_pool,
   'players',coalesce((
     SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
       'player_id',r.player_id,'player_name',r.player_name,
       'entry_number',r.entry_number,'chip_count',r.chip_count,
       'is_active',r.is_active,'position',r.position,'prize',r.prize,
       'is_itm',coalesce(t.itm_places>0 AND (
         (r.position>0 AND r.position<=t.itm_places)
         OR (r.is_active AND t.players_remaining>0 AND t.players_remaining<=t.itm_places)),false),
       'table_id',r.table_id,'seat_number',r.seat_number
     ) ORDER BY r.is_active DESC,
       CASE WHEN r.position>0 THEN r.position ELSE 2147483647 END,
       r.chip_count DESC,r.entry_number DESC,r.player_id)
     FROM effective r
   ),'[]'::jsonb)
 ),s.ambiguous INTO result,v_ambiguous
 FROM tour t CROSS JOIN summary s;
 IF NOT FOUND THEN
   RETURN pg_catalog.jsonb_build_object('error','Tournament not found');
 END IF;
 IF v_ambiguous THEN
   RAISE EXCEPTION 'leaderboard_generation_evidence_ambiguous';
 END IF;
 RETURN result;
END;
$reader$;
BEGIN
 IF current_user<>'postgres' OR md5(definition)<>'666044fe3e7960010f8bf122dc7981f0'
 OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=target
   AND p.proowner='postgres'::regrole AND NOT p.prosecdef AND p.provolatile='v'
   AND p.proconfig IS NULL
   AND p.proacl::text='{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}') THEN
   RAISE EXCEPTION 'leaderboard_entry_generations_parent_drift';
 END IF;
 SELECT replace(p.prosrc,chr(13),''),to_jsonb(p)-'prosrc'
 INTO STRICT old_body,before_metadata FROM pg_proc p WHERE p.oid=target;
 IF length(definition)-length(replace(definition,old_body,''))<>length(old_body) THEN
   RAISE EXCEPTION 'leaderboard_entry_generations_body_not_unique';
 END IF;
 EXECUTE replace(definition,old_body,new_body);
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=target
   AND md5(replace(p.prosrc,chr(13),''))='e27f2bd92ee459d30abae320db5c9514'
   AND to_jsonb(p)-'prosrc'=before_metadata) THEN
   RAISE EXCEPTION 'leaderboard_entry_generations_postcondition';
 END IF;
END $patch$;
COMMIT;
