-- Disposable database only. The two V04 checks must compose with the 502 receipt guard.
BEGIN READ ONLY;
DO $test$
DECLARE
  f regprocedure := 'public.manual_confirm_bank_transaction(uuid,uuid,text)'::regprocedure;
  src text := replace(pg_get_functiondef(f), chr(13), '');
  receipt integer := strpos(src, 'manual_receipt_requires_reconciliation');
  priced integer := strpos(src, 'IF v_reg.price_snapshot IS NOT NULL THEN');
  cohort integer := strpos(src, 'v04_registration_requires_intent_workflow');
  tour_lock integer := strpos(src, 'PERFORM 1 FROM public.tournaments WHERE id=v_reg.tournament_id FOR UPDATE;');
BEGIN
  IF NOT (receipt > 0 AND receipt < priced AND priced < cohort AND cohort < tour_lock)
     OR strpos(substr(src, tour_lock), 'IF coalesce(public.is_club_cashier(v_actor,v_club),false) IS NOT TRUE THEN') = 0
     OR strpos(src, 'private.v04_commits_v1 c WHERE c.registration_id=v_reg.id') = 0 THEN
    RAISE EXCEPTION 'v04_manual_bank_fences_missing_or_out_of_order';
  END IF;
END $test$;
ROLLBACK;
