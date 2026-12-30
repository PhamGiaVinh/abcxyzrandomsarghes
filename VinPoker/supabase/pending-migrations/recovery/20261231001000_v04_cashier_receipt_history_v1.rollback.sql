-- CRITICAL / HOLD. V04 allocated cashier reader only, after 20261208023000.
-- Alternative to 285 for this reader. Never apply both to the same definition.
-- Restore the allocated reader before reverting its parent. Keep migration history.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $patch$
DECLARE
  target constant regprocedure := 'public.cashier_tour_worklist_v1(uuid,uuid,text,text,integer,integer)'::regprocedure;
  prior record;
  body text;
  part record;
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'v04_history_context_mismatch';
  END IF;
  SELECT * INTO STRICT prior FROM pg_proc WHERE oid=target;
  body := replace(pg_get_functiondef(target),chr(13),'');
  IF md5(body) <> 'ed3b6e10d8733c2206ab88673a8f535c' OR NOT prior.prosecdef OR prior.proowner <> 'postgres'::regrole THEN
    RAISE EXCEPTION 'v04_history_parent_drift';
  END IF;
  FOR part IN SELECT * FROM (VALUES
    ($old$v_result jsonb; v_terminal boolean;$old$,$new$v_result jsonb;$new$),
    ($old$  SELECT t.status IN ('completed','cancelled') INTO STRICT v_terminal FROM public.tournaments t WHERE t.id=p_tournament_id AND t.club_id=p_club_id;
  IF p_page IS NULL$old$,$new$  IF p_page IS NULL$new$),
    ($old$receipt.receipt_code,receipt.table_number,receipt.seat_number,
      (v_terminal OR (receipt.receipt_code IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.tournament_entries e
        JOIN public.tournament_seats st ON st.id=e.seat_id AND st.entry_id=e.id
          AND st.tournament_id=e.tournament_id AND st.player_id=e.player_id
          AND st.entry_number=e.entry_no AND st.is_active AND st.status='active'
        JOIN public.tournament_tables tt ON tt.id=st.tournament_table_id
          AND tt.tournament_id=st.tournament_id AND tt.table_session_id=st.table_session_id
          AND tt.status='active' AND tt.table_number=receipt.table_number
        JOIN public.table_sessions ts ON ts.id=st.table_session_id AND ts.closed_at IS NULL
          AND ts.tournament_id=st.tournament_id AND ts.club_id=p_club_id AND ts.game_table_id=tt.game_table_id
        WHERE e.id=receipt.entry_id AND e.registration_id=r.id AND e.player_id=r.player_id
          AND e.tournament_id=r.tournament_id AND e.status='seated'
          AND st.id=receipt.seat_id AND st.seat_number=receipt.seat_number
          AND tt.game_table_id=receipt.table_id AND receipt.cancelled_at IS NULL
      ))) AS receipt_is_historical,$old$,$new$receipt.receipt_code,receipt.table_number,receipt.seat_number,$new$),
    ($old$SELECT s.receipt_code,s.table_number,s.seat_number,s.entry_id,s.seat_id,s.table_id,s.cancelled_at$old$,$new$SELECT s.receipt_code,s.table_number,s.seat_number$new$),
    ($old$(s.status IN ('issued','printed') OR (v_terminal AND s.status='superseded'))$old$,$new$s.status IN ('issued','printed')$new$)
  ) AS changes(anchor,replacement) LOOP
    IF (length(body)-length(replace(body,part.anchor,''))) <> length(part.anchor) THEN
      RAISE EXCEPTION 'v04_history_anchor_drift';
    END IF;
    body := replace(body,part.anchor,part.replacement);
  END LOOP;
  EXECUTE body;
  IF md5(replace(pg_get_functiondef(target),chr(13),'')) <> 'ed7652aa430977cf0a922d8d39585e77'
    OR NOT EXISTS (SELECT FROM pg_proc WHERE oid=target
      AND proowner=prior.proowner AND prosecdef=prior.prosecdef
      AND proacl IS NOT DISTINCT FROM prior.proacl
      AND proconfig IS NOT DISTINCT FROM prior.proconfig) THEN
    RAISE EXCEPTION 'v04_history_result_drift';
  END IF;
END $patch$;
COMMIT;
