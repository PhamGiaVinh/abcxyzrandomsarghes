-- Isolated TEST only. Use a seated registration paid entirely from one V04 intent.
-- Supply psql variables cashier, club, tour, registration and session_id.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
SET LOCAL request.jwt.claim.sub = :'cashier';
SET LOCAL test.club = :'club';
SET LOCAL test.tour = :'tour';
SET LOCAL test.registration = :'registration';
SET LOCAL test.session_id = :'session_id';

DO $test$
DECLARE
  reg uuid := current_setting('test.registration')::uuid;
  sid uuid := current_setting('test.session_id')::uuid;
  club uuid := current_setting('test.club')::uuid;
  tour uuid := current_setting('test.tour')::uuid;
  paid bigint;
  current_row jsonb;
  historical_row jsonb;
BEGIN
  IF current_database() <> 'vinpoker_owned_v01_final64_20261211c'
     OR current_setting('data_directory') NOT LIKE '/dev/shm/vp-i-%/db' THEN
    RAISE EXCEPTION 'isolated TEST required';
  END IF;
  SELECT c.total_pay INTO STRICT paid
    FROM private.v04_commits_v1 c
    JOIN public.tournament_entries e ON e.registration_id = c.registration_id
    JOIN public.tournament_seats s ON s.id = e.seat_id AND s.entry_id = e.id
    JOIN public.table_sessions ts ON ts.id = s.table_session_id
   WHERE c.registration_id = reg AND s.is_active AND s.table_session_id = sid
     AND ts.club_id = club AND ts.tournament_id = tour AND ts.closed_at IS NULL;
  current_row := public.cashier_tour_worklist_v1(club,tour,reg::text,'all',0,2)->'rows'->0;
  IF current_row->>'id' IS DISTINCT FROM reg::text
     OR current_row->'receipt_is_historical' IS DISTINCT FROM 'false'::jsonb
     OR nullif(current_row->>'receipt_code','') IS NULL
     OR (current_row->>'received')::bigint IS DISTINCT FROM paid THEN
    RAISE EXCEPTION 'current receipt or allocated amount missing';
  END IF;

  UPDATE public.table_sessions SET closed_at = clock_timestamp() WHERE id = sid AND closed_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'fixture session changed'; END IF;
  historical_row := public.cashier_tour_worklist_v1(club,tour,reg::text,'all',0,2)->'rows'->0;
  IF historical_row->'receipt_is_historical' IS DISTINCT FROM 'true'::jsonb
     OR historical_row - 'receipt_is_historical' IS DISTINCT FROM current_row - 'receipt_is_historical' THEN
    RAISE EXCEPTION 'closed session must change only the history marker';
  END IF;
END $test$;
ROLLBACK;
