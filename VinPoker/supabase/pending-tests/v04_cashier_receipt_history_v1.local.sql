-- Local regression only. Caller supplies an authenticated TEST cashier in a
-- read-only transaction after one paid entry busts and its paid reentry seats.
-- Set LOCAL test.v04_club, test.v04_tour, test.v04_first and test.v04_second
-- to the club UUID, tournament UUID and the two server-issued receipt codes.
DO $test$
DECLARE
  club uuid := current_setting('test.v04_club')::uuid;
  tour uuid := current_setting('test.v04_tour')::uuid;
  codes text[] := ARRAY[current_setting('test.v04_first'),current_setting('test.v04_second')];
  result jsonb;
  item jsonb;
  first_row jsonb;
BEGIN
  IF current_setting('transaction_read_only') <> 'on' OR current_user <> 'authenticated'
    OR coalesce((SELECT shobj_description(oid,'pg_database') FROM pg_database
        WHERE datname=current_database()),'') NOT LIKE 'vinpoker-owned-%'
    OR codes[1]=codes[2] OR btrim(codes[1])='' OR btrim(codes[2])='' THEN
    RAISE EXCEPTION 'v04_history_test_fixture_required';
  END IF;
  FOR i IN 1..2 LOOP
    result := public.cashier_tour_worklist_v1(club,tour,codes[i],'all',0,50);
    item := result->'rows'->0;
    IF jsonb_array_length(result->'rows') IS DISTINCT FROM 1
      OR item->>'receipt_code' IS DISTINCT FROM codes[i]
      OR (item->>'tournament_id')::uuid IS DISTINCT FROM tour
      OR item->>'status' IS DISTINCT FROM 'confirmed'
      OR item->'receipt_is_historical' IS DISTINCT FROM to_jsonb(i=1)
      OR item->>'id' IS NULL OR item->>'player_id' IS NULL
      OR NOT coalesce((item->>'received')::numeric=(item->>'total_pay')::numeric
          AND (item->>'total_pay')::numeric>0,false) THEN
      RAISE EXCEPTION 'v04_history_wrong_receipt_at_position_%',i;
    END IF;
    IF i=1 THEN
      first_row := item;
    ELSIF first_row->>'player_id' IS DISTINCT FROM item->>'player_id'
       OR first_row->>'id'=item->>'id' THEN
      RAISE EXCEPTION 'v04_history_wrong_registration_pair';
    END IF;
  END LOOP;
END $test$;
