-- CRITICAL / HOLD. Exact prior reader restoration, no source row changes.
-- Restores the demonstrated duplicate/snapshot/ITM defects;use only as approved recovery.
BEGIN;
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='30s';
DO $patch$
DECLARE target regprocedure:='public.get_tournament_leaderboard(uuid)'::regprocedure;
 definition text:=replace(pg_get_functiondef(target),chr(13),'');body text;before_metadata jsonb;
 original_body text:=$original$
DECLARE
    v_tournament RECORD;
    v_remaining INTEGER;
    v_itm_places INTEGER;
    v_result JSONB;
BEGIN
    SELECT * INTO v_tournament FROM public.tournaments WHERE id = p_tournament_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('error', 'Tournament not found');
    END IF;

    v_remaining := v_tournament.players_remaining;
    v_itm_places := v_tournament.itm_places;

    SELECT jsonb_agg(
        jsonb_build_object(
            'player_id', tec.player_id,
            'player_name', COALESCE(p.display_name, tec.player_id::text),
            'entry_number', tec.entry_number,
            'chip_count', tec.chip_count,
            'is_active', ts.is_active,
            'position', COALESCE(te.position, 0),
            'prize', COALESCE(te.prize, 0),
            'is_itm', CASE
                WHEN (te.position IS NOT NULL AND te.position <= v_itm_places) OR (te.position IS NULL AND v_remaining <= v_itm_places)
                THEN TRUE
                ELSE FALSE
            END,
            'table_id', ts.table_id,
            'seat_number', ts.seat_number
        ) ORDER BY COALESCE(te.position, 0) DESC, tec.chip_count DESC
    ) INTO v_result
    FROM public.tournament_chip_counts tec
    LEFT JOIN public.tournament_seats ts ON ts.tournament_id = tec.tournament_id AND ts.player_id = tec.player_id AND ts.entry_number = tec.entry_number
    LEFT JOIN public.tournament_eliminations te ON te.tournament_id = tec.tournament_id AND te.player_id = tec.player_id AND te.entry_number = tec.entry_number
    LEFT JOIN public.profiles p ON p.user_id = tec.player_id
    WHERE tec.tournament_id = p_tournament_id;

    RETURN jsonb_build_object(
        'tournament_id', p_tournament_id,
        'players_remaining', v_remaining,
        'itm_places', v_itm_places,
        'average_stack', v_tournament.average_stack,
        'prize_pool', v_tournament.prize_pool,
        'players', COALESCE(v_result, '[]'::JSONB)
    );
END;
$original$;
BEGIN
 IF current_user<>'postgres'OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=target
  AND md5(replace(p.prosrc,chr(13),''))='e27f2bd92ee459d30abae320db5c9514'
  AND p.proowner='postgres'::regrole AND NOT p.prosecdef AND p.provolatile='v'
  AND p.proconfig IS NULL
  AND p.proacl::text='{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}')THEN
  RAISE EXCEPTION 'leaderboard_entry_generations_recovery_drift';END IF;
 SELECT replace(p.prosrc,chr(13),''),to_jsonb(p)-'prosrc'INTO STRICT body,before_metadata FROM pg_proc p WHERE p.oid=target;
 IF length(definition)-length(replace(definition,body,''))<>length(body)THEN RAISE EXCEPTION 'leaderboard_entry_generations_recovery_body_not_unique';END IF;
 EXECUTE replace(definition,body,original_body);
 IF md5(replace(pg_get_functiondef(target),chr(13),''))<>'666044fe3e7960010f8bf122dc7981f0'
 OR(SELECT to_jsonb(p)-'prosrc'FROM pg_proc p WHERE p.oid=target)IS DISTINCT FROM before_metadata THEN
  RAISE EXCEPTION 'leaderboard_entry_generations_recovery_postcondition';END IF;
END $patch$;
COMMIT;
