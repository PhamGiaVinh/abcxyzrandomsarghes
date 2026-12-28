\set ON_ERROR_STOP on
DO $$
BEGIN
 IF (SELECT count(*) FROM ai_fixture.events) <> 6 OR
    (SELECT count(*) FROM public.tournament_registrations r JOIN public.tournaments t
      ON t.id=r.tournament_id AND t.club_id=r.club_id
      WHERE t.free_rake_used=1 AND r.status='pending' AND r.cashier_paid_at IS NOT NULL
      AND r.total_pay=1000000 AND r.total_pay=(
        SELECT sum(m.applied_amount) FROM public.cashier_buyin_movements m
        JOIN ai_fixture.events e ON e.source_id=m.id AND e.kind='cash.applied'
        WHERE m.registration_id=r.id AND e.registration_id=r.id AND e.club_id=r.club_id
          AND e.tournament_id=r.tournament_id)) <> 2
 THEN RAISE EXCEPTION 'ledger mismatch after restart'; END IF;
END $$;
SET ROLE authenticated;
DO $$
BEGIN
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 IF (SELECT count(*) FROM ai_fixture.events) <> 3 OR EXISTS (
   SELECT FROM ai_fixture.events WHERE club_id <> '92000000-0000-4000-8000-000000000001')
 THEN RAISE EXCEPTION 'wrong cashier scope'; END IF;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000003',true);
 IF EXISTS (SELECT FROM ai_fixture.events) THEN RAISE EXCEPTION 'player sees staff ledger'; END IF;
END $$;
RESET ROLE;
SELECT 'Verified 2 registrations, 4 movements, paid pending, recipient scope after restart';
