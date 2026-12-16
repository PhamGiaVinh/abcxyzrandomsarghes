-- Disposable TEST snapshot only. Requires paid re-entries already busted
-- while registration for the tournament remains open. No fixture writes.
BEGIN READ ONLY;
DO $test$
DECLARE
  sample record;
  result jsonb;
  item jsonb;
  checked integer := 0;
BEGIN
  FOR sample IN
    SELECT r.id, r.tournament_id, t.club_id, c.actor, r.player_id, r.total_pay,
           d.receipt_code, d.table_number, d.seat_number
      FROM public.tournament_registrations r
      JOIN public.tournaments t ON t.id=r.tournament_id AND t.status='registering'
      JOIN public.tournament_entries e ON e.registration_id=r.id AND e.status='busted'
        AND e.tournament_id=t.id AND e.player_id=r.player_id
      JOIN public.seat_draw_receipts d ON d.entry_id=e.id AND d.registration_id=r.id
        AND d.status IN ('issued','printed') AND d.cancelled_at IS NULL
      CROSS JOIN LATERAL (
        SELECT u.id AS actor FROM auth.users u
         WHERE public.is_club_cashier(u.id,t.club_id) AND u.id<>r.player_id
         ORDER BY u.id LIMIT 1
      ) c
     WHERE r.source_entry_id IS NOT NULL AND r.status='confirmed'
       AND NOT public.is_club_cashier(r.player_id,t.club_id)
       AND NOT EXISTS (SELECT FROM public.tournament_seats s WHERE s.entry_id=e.id AND s.is_active)
       AND r.total_pay=(SELECT sum(m.applied_amount) FROM public.cashier_buyin_movements m
         WHERE m.registration_id=r.id AND m.purpose='buyin' AND m.direction='in')
  LOOP
    PERFORM set_config('request.jwt.claim.sub',sample.actor::text,true);
    result := public.cashier_tour_worklist_v1(sample.club_id,sample.tournament_id,sample.id::text,'all',0,50);
    SELECT value INTO STRICT item FROM jsonb_array_elements(result->'rows') WHERE value->>'id'=sample.id::text;
    IF (item->>'receipt_is_historical')::boolean IS DISTINCT FROM true
      OR item->>'receipt_code' IS DISTINCT FROM sample.receipt_code
      OR (item->>'table_number')::integer IS DISTINCT FROM sample.table_number
      OR (item->>'seat_number')::integer IS DISTINCT FROM sample.seat_number
      OR (item->>'received')::bigint IS DISTINCT FROM sample.total_pay
      OR item->>'bucket' IS DISTINCT FROM 'completed' THEN
      RAISE EXCEPTION 'busted entry receipt history mismatch';
    END IF;
    PERFORM set_config('request.jwt.claim.sub',sample.player_id::text,true);
    result := public.cashier_tour_worklist_v1(sample.club_id,sample.tournament_id,sample.id::text,'all',0,50);
    IF result->>'error' IS DISTINCT FROM 'actor_not_allowed' OR result ? 'rows' THEN
      RAISE EXCEPTION 'cashier worklist disclosed to player';
    END IF;
    checked := checked+1;
  END LOOP;
  IF checked=0 THEN RAISE EXCEPTION 'missing paid busted reentry fixture'; END IF;
  PERFORM set_config('test.v02_checked',checked::text,true);
END $test$;
SELECT json_build_object('checked',current_setting('test.v02_checked')::integer);
ROLLBACK;
