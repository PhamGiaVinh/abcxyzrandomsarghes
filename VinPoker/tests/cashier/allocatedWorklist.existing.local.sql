-- Disposable TEST only. Run before seating a pending, fully allocated split payment.
BEGIN READ ONLY;
DO $test$
DECLARE
  target record;
  item jsonb;
  rows_seen jsonb;
BEGIN
  SELECT r.id, r.tournament_id, r.club_id, r.reference_code, r.total_pay, c.actor_id, r.player_id
    INTO STRICT target
    FROM public.tournament_registrations r
    JOIN private.v04_commits_v1 c ON c.registration_id = r.id
    JOIN public.tournaments t ON t.id = r.tournament_id
   WHERE r.status = 'pending' AND t.status = 'active' AND r.cashier_seating_error IS NULL
     AND public.is_club_cashier(c.actor_id, r.club_id)
     AND NOT public.is_club_cashier(r.player_id, r.club_id)
     AND (SELECT count(*) >= 2 AND sum(a.amount) = r.total_pay
            FROM private.v04_allocations_v1 a WHERE a.intent_id = c.intent_id)
   ORDER BY r.committed_at DESC LIMIT 1;

  PERFORM set_config('request.jwt.claim.sub', target.player_id::text, true);
  IF public.cashier_tour_worklist_v1(target.club_id,target.tournament_id,target.reference_code,'all',0,50)
     IS DISTINCT FROM '{"ok":false,"error":"actor_not_allowed"}'::jsonb THEN
    RAISE EXCEPTION 'noncashier worklist access';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', target.actor_id::text, true);
  rows_seen := public.cashier_tour_worklist_v1(target.club_id,target.tournament_id,target.reference_code,'all',0,50)->'rows';
  SELECT value INTO STRICT item FROM jsonb_array_elements(rows_seen) WHERE value->>'id' = target.id::text;
  IF (item->>'received')::bigint IS DISTINCT FROM target.total_pay
     OR item->>'bucket' IS DISTINCT FROM 'waiting_seat'
     OR (item->>'receipt_is_historical')::boolean IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'allocated registration misclassified';
  END IF;
END $test$;
ROLLBACK;
