-- Pending CRITICAL, read projection only. Apply after the selected worklist
-- (legacy or allocated). Revert this patch before switching payment readers.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $patch$
DECLARE
  target constant regprocedure := 'public.cashier_tour_worklist_v1(uuid,uuid,text,text,integer,integer)'::regprocedure;
  body text := replace(pg_get_functiondef(target),chr(13),'');
  expected text;
BEGIN
  IF current_user <> 'postgres' OR NOT EXISTS (
    SELECT FROM pg_proc WHERE oid=target AND prosecdef AND proowner='postgres'::regrole
      AND proacl::text='{postgres=X/postgres,authenticated=X/postgres}'
  ) THEN RAISE EXCEPTION 'cashier_worklist_authority_drift'; END IF;
  expected := CASE md5(body)
    WHEN '52958d2950d084bbe5ec2bccb1744b47' THEN '8ac5290315cecce0cbef67e5e2d35f8e'
    WHEN 'c03f876fcb955dcb17378e6ca547a603' THEN 'a4832da859d4c88666a18d4914a85b97'
  END;
  IF expected IS NULL THEN RAISE EXCEPTION 'cashier_worklist_parent_drift'; END IF;
  body := replace(body,$a$LEFT JOIN LATERAL (SELECT s.receipt_code,s.table_number,s.seat_number$a$,$b$LEFT JOIN LATERAL (SELECT s.receipt_code,s.table_number,s.seat_number,s.entry_id,s.seat_id,s.table_id,s.cancelled_at$b$);
  body := replace(body,$a$v_terminal AS receipt_is_historical$a$,$b$(v_terminal OR (receipt.receipt_code IS NOT NULL AND NOT EXISTS (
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
      ))) AS receipt_is_historical$b$);
  EXECUTE body;
  IF md5(replace(pg_get_functiondef(target),chr(13),'')) IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'cashier_worklist_result_drift';
  END IF;
END $patch$;
COMMIT;
