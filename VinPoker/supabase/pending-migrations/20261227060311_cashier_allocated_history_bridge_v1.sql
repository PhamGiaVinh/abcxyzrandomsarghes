-- CRITICAL / HOLD. PT421 allocated reader only. Do not stack with the terminal/history branch.
-- Read projection only. Preserve allocation totals, cashier scope, grants and every receipt.
-- Rollback requires the exact successor and the matching script in recovery/.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $bridge$
DECLARE
  target CONSTANT regprocedure := 'public.cashier_tour_worklist_v1(uuid,uuid,text,text,integer,integer)'::regprocedure;
  prior pg_proc%ROWTYPE;
  body text;
  change record;
BEGIN
  SELECT * INTO STRICT prior FROM pg_proc WHERE oid = target;
  IF current_user <> 'postgres' OR prior.proowner <> 'postgres'::regrole OR NOT prior.prosecdef
     OR prior.proacl::text IS DISTINCT FROM '{postgres=X/postgres,authenticated=X/postgres}' THEN
    RAISE EXCEPTION 'cashier_history_authority_drift';
  END IF;
  body := replace(pg_get_functiondef(target),chr(13),'');
  IF md5(body) IS DISTINCT FROM 'ed7652aa430977cf0a922d8d39585e77'
     OR md5(replace(pg_get_functiondef('private.v04_registration_paid_v1(uuid)'::regprocedure),chr(13),''))
        IS DISTINCT FROM '39848a6c5466b391af322869bebeee05' THEN
    RAISE EXCEPTION 'cashier_history_parent_drift';
  END IF;

  FOR change IN SELECT * FROM (VALUES
    ($old$v_result jsonb;$old$, $new$v_result jsonb; v_terminal boolean;$new$),
    ($old$  IF p_page IS NULL$old$, $new$  v_terminal:=(SELECT t.status IN('completed','cancelled') FROM public.tournaments t WHERE t.id=p_tournament_id AND t.club_id=p_club_id);
  IF p_page IS NULL$new$),
    ($old$receipt.receipt_code,receipt.table_number,receipt.seat_number,$old$, $new$receipt.receipt_code,receipt.table_number,receipt.seat_number,(v_terminal OR (receipt.receipt_code IS NOT NULL AND NOT EXISTS (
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
      ))) AS receipt_is_historical,$new$),
    ($old$LEFT JOIN LATERAL (SELECT s.receipt_code,s.table_number,s.seat_number$old$, $new$LEFT JOIN LATERAL (SELECT s.receipt_code,s.table_number,s.seat_number,s.entry_id,s.seat_id,s.table_id,s.cancelled_at$new$),
    ($old$s.status IN ('issued','printed')$old$, $new$(s.status IN ('issued','printed') OR (v_terminal AND s.status='superseded'))$new$)
  ) AS edits(anchor, replacement) LOOP
    IF length(body) - length(replace(body,change.anchor,'')) <> length(change.anchor) THEN
      RAISE EXCEPTION 'cashier_history_seam_drift';
    END IF;
    body := replace(body,change.anchor,change.replacement);
  END LOOP;
  EXECUTE body;

  IF md5(replace(pg_get_functiondef(target),chr(13),'')) IS DISTINCT FROM 'a4832da859d4c88666a18d4914a85b97'
     OR NOT EXISTS (SELECT FROM pg_proc WHERE oid = target AND proowner = prior.proowner
       AND proacl = prior.proacl AND proconfig IS NOT DISTINCT FROM prior.proconfig
       AND prosecdef = prior.prosecdef)
     OR NOT has_function_privilege('authenticated',target,'EXECUTE')
     OR has_function_privilege('anon',target,'EXECUTE')
     OR has_function_privilege('service_role',target,'EXECUTE') THEN
    RAISE EXCEPTION 'cashier_history_result_drift';
  END IF;
END $bridge$;
COMMIT;
