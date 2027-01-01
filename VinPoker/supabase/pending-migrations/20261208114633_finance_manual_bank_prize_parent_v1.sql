-- Forward-only compatibility for the verified historical K04 old371 parent.
-- Source prize drawer writer: existing20261121055644, unchanged.
-- CRITICAL: pending; no production authorization. No backfill or payment replay.
-- Recovery before new prize facts only; once used, retain facts and forward repair.
-- Pending review. Roll forward to suspend new cash payouts if rollback is needed.
-- Preserve all committed prize payments and drawer movements. No backfill.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
SET LOCAL search_path=pg_catalog,public;
LOCK TABLE public.cashier_buyin_movements,public.tournament_prize_payments IN ACCESS EXCLUSIVE MODE NOWAIT;
DO $parent$
DECLARE actual jsonb;
BEGIN
 IF (SELECT count(*) FROM pg_class WHERE oid IN('public.cashier_buyin_movements'::regclass,
   'public.tournament_prize_payments'::regclass) AND relowner='postgres'::regrole AND relrowsecurity)<>2
 THEN RAISE EXCEPTION 'finance_prize_manual_parent_table_authority_drift';END IF;
 IF (SELECT md5(pg_get_constraintdef(oid))FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass AND conname='cashier_movement_shape') IS DISTINCT FROM '95c18b4be1387429910b7a5c2e4fdf4c'
 OR(SELECT md5(pg_get_constraintdef(oid))FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass AND conname='cashier_buyin_movements_purpose_check') IS DISTINCT FROM '431e6da4151e757082580b15d9957848'
 THEN RAISE EXCEPTION 'finance_prize_manual_parent_constraint_drift';END IF;
 IF EXISTS(SELECT FROM pg_attribute WHERE attrelid='public.cashier_buyin_movements'::regclass AND attname='prize_payment_id'AND NOT attisdropped)
 OR to_regclass('public.cashier_movement_prize_payment_unique')IS NOT NULL
 OR to_regprocedure('private.cashier_record_prize_drawer_outflow_v1()')IS NOT NULL
 OR EXISTS(SELECT FROM pg_trigger WHERE tgrelid='public.tournament_prize_payments'::regclass AND tgname='cashier_prize_drawer_outflow')
 THEN RAISE EXCEPTION 'finance_prize_manual_parent_collision';END IF;
 SELECT jsonb_agg(jsonb_build_object('schema',n.nspname,'name',p.proname,'args',pg_get_function_identity_arguments(p.oid),'body',md5(p.prosrc),'owner',pg_get_userbyid(p.proowner),'definer',p.prosecdef,'volatility',p.provolatile,'config',p.proconfig,'acl',p.proacl::text)ORDER BY n.nspname,p.proname,pg_get_function_identity_arguments(p.oid))INTO actual FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE (n.nspname='private'AND p.proname='multi_day_payout_source_fence_v1') OR (n.nspname='public'AND p.proname='cashier_shift_summary_v1') OR (n.nspname='public'AND p.proname='cashier_cashflow_range_v1') OR (n.nspname='private'AND p.proname='is_verified_multi_day_payment_v1') OR (n.nspname='public'AND p.proname='is_club_cashier') OR (n.nspname='public'AND p.proname='pay_finalized_part_time_payroll_statement') OR (n.nspname='public'AND p.proname='manual_confirm_bank_transaction');
 IF actual IS DISTINCT FROM $expected$[{"acl":"{postgres=X/postgres}","args":"row_value tournament_prize_payments","body":"7a154a2c8c0be3a4a0e9b9fbe0edda36","name":"is_verified_multi_day_payment_v1","owner":"postgres","config":["search_path=\"\""],"schema":"private","definer":false,"volatility":"s"},{"acl":"{postgres=X/postgres}","args":"","body":"442f372d4edb76d720a21cbcd000266d","name":"multi_day_payout_source_fence_v1","owner":"postgres","config":["search_path=\"\""],"schema":"private","definer":true,"volatility":"v"},{"acl":"{postgres=X/postgres,authenticated=X/postgres}","args":"p_club_id uuid, p_from timestamp with time zone, p_to timestamp with time zone","body":"3692fcd4cfc7853c64d797f95c95147b","name":"cashier_cashflow_range_v1","owner":"postgres","config":["search_path=public, pg_temp"],"schema":"public","definer":true,"volatility":"v"},{"acl":"{postgres=X/postgres,authenticated=X/postgres}","args":"p_shift_id uuid","body":"2510ca3e1baa08a4d158aedc2070447b","name":"cashier_shift_summary_v1","owner":"postgres","config":["search_path=public, pg_temp"],"schema":"public","definer":true,"volatility":"v"},{"acl":"{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}","args":"_user_id uuid, _club_id uuid","body":"1aec6322d94543227ecd2bf70d1eb2aa","name":"is_club_cashier","owner":"postgres","config":["search_path=public"],"schema":"public","definer":true,"volatility":"s"},{"acl":"{postgres=X/postgres,authenticated=X/postgres}","args":"p_bank_transaction_id uuid, p_registration_id uuid, p_reason text","body":"3a3e744d273ee1df73da6efc3648b26a","name":"manual_confirm_bank_transaction","owner":"postgres","config":["search_path=public"],"schema":"public","definer":true,"volatility":"v"},{"acl":"{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}","args":"p_statement_id uuid, p_payment_method text, p_payment_reference text, p_idempotency_key text, p_note text","body":"aef6ec6ce2d1db9fe44ed43bf8bd4d08","name":"pay_finalized_part_time_payroll_statement","owner":"postgres","config":["search_path=public"],"schema":"public","definer":true,"volatility":"v"}]$expected$::jsonb THEN RAISE EXCEPTION 'finance_prize_manual_parent_function_or_authority_drift';END IF;
END $parent$;


ALTER TABLE public.cashier_buyin_movements
  ADD COLUMN prize_payment_id uuid REFERENCES public.tournament_prize_payments(id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX cashier_movement_prize_payment_unique
  ON public.cashier_buyin_movements(prize_payment_id) WHERE prize_payment_id IS NOT NULL;

-- Wrap the captured legacy shape, keeping its checks on all existing movement kinds.
DO $migration$
DECLARE previous_shape text;
BEGIN
  SELECT pg_get_expr(conbin,conrelid) INTO STRICT previous_shape
  FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass
    AND conname='cashier_movement_shape' AND contype='c' AND convalidated;
  ALTER TABLE public.cashier_buyin_movements
    DROP CONSTRAINT cashier_buyin_movements_purpose_check,
    DROP CONSTRAINT cashier_movement_shape;
  ALTER TABLE public.cashier_buyin_movements ADD CONSTRAINT cashier_buyin_movements_purpose_check
    CHECK (purpose IN ('buyin','refund','drawer_adjustment','prize_payout'));
  EXECUTE format($ddl$
    ALTER TABLE public.cashier_buyin_movements ADD CONSTRAINT cashier_movement_shape
    CHECK (
      (purpose IN ('buyin','refund','drawer_adjustment') AND prize_payment_id IS NULL AND (%s))
      OR (purpose='prize_payout' AND prize_payment_id IS NOT NULL AND tournament_id IS NOT NULL
        AND method='cash' AND direction='out' AND shift_id IS NOT NULL AND registration_id IS NULL
        AND refund_id IS NULL AND bank_transaction_id IS NULL AND applied_amount=amount)
    )$ddl$,previous_shape);
END $migration$;

-- Preserve the post-finalization funding fence. Its only new accepted movement
-- is a debit derived from the verified prize payment of this transaction.
DO $migration$
DECLARE
  target regprocedure:='private.multi_day_payout_source_fence_v1()'::regprocedure;
  definition text:=replace(pg_get_functiondef(target),chr(13),'');
  anchor text:=$old$ ELSIF TG_TABLE_NAME='cashier_buyin_movements' THEN$old$;
BEGIN
  IF (SELECT md5(replace(prosrc,chr(13),'')) FROM pg_proc WHERE oid=target)
      IS DISTINCT FROM '442f372d4edb76d720a21cbcd000266d'
    OR length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN
    RAISE EXCEPTION 'cashier_prize_drawer_source_fence_drift';
  END IF;
  EXECUTE replace(definition,anchor,anchor||$new$
   IF NEW.purpose='prize_payout' AND EXISTS(
     SELECT 1 FROM public.tournament_prize_payments p
     JOIN public.cashier_till_shifts s ON s.id=NEW.shift_id AND s.club_id=p.club_id AND s.closed_at IS NULL
     WHERE p.id=NEW.prize_payment_id AND p.club_id=NEW.club_id AND p.tournament_id=NEW.tournament_id
       AND p.paid_by=NEW.actor_id AND p.prize_amount=NEW.amount AND p.method='cash' AND p.status='paid'
       AND private.is_verified_multi_day_payment_v1(p)
   ) THEN RETURN NEW; END IF;$new$);
END $migration$;

CREATE FUNCTION private.cashier_record_prize_drawer_outflow_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  actor uuid:=auth.uid();
  shift public.cashier_till_shifts%ROWTYPE;
  available numeric;
BEGIN
  IF actor IS NULL OR NEW.paid_by IS DISTINCT FROM actor
     OR NOT public.is_club_cashier(actor,NEW.club_id)
     OR (NEW.multi_day_participation_id IS NOT NULL AND NOT private.is_verified_multi_day_payment_v1(NEW)) THEN
    RAISE EXCEPTION 'cash_prize_drawer_actor_or_payment_invalid' USING ERRCODE='42501';
  END IF;
  -- The payout writer already holds a tournament or event lock. A buy-in or refund can
  -- hold this shift while waiting for those locks; never wait back on it.
  BEGIN
    SELECT * INTO shift FROM public.cashier_till_shifts
      WHERE club_id=NEW.club_id AND closed_at IS NULL FOR UPDATE NOWAIT;
  EXCEPTION WHEN lock_not_available THEN
    RAISE EXCEPTION 'cash_prize_drawer_busy' USING ERRCODE='55P03';
  END;
  IF shift.id IS NULL THEN
    RAISE EXCEPTION 'cash_prize_requires_open_shift' USING ERRCODE='23514';
  END IF;
  SELECT shift.opening_cash+coalesce(sum(CASE m.direction WHEN 'in' THEN m.amount ELSE -m.amount END),0)
    INTO available FROM public.cashier_buyin_movements m
    WHERE m.shift_id=shift.id AND m.method='cash';
  IF NEW.prize_amount<>trunc(NEW.prize_amount) OR NEW.prize_amount<=0 OR NEW.prize_amount>available THEN
    RAISE EXCEPTION 'cash_prize_drawer_amount_unavailable' USING ERRCODE='23514';
  END IF;
  INSERT INTO public.cashier_buyin_movements
    (club_id,tournament_id,shift_id,prize_payment_id,direction,method,purpose,amount,applied_amount,actor_id,idempotency_key)
  VALUES
    (NEW.club_id,NEW.tournament_id,shift.id,NEW.id,'out','cash','prize_payout',NEW.prize_amount,NEW.prize_amount,actor,'prize:'||NEW.id::text);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.cashier_record_prize_drawer_outflow_v1() FROM PUBLIC,anon,authenticated,service_role;

CREATE TRIGGER cashier_prize_drawer_outflow
AFTER INSERT ON public.tournament_prize_payments
FOR EACH ROW WHEN (NEW.method='cash' AND NEW.status='paid')
EXECUTE FUNCTION private.cashier_record_prize_drawer_outflow_v1();

-- Keep the existing refund field and add a separate, authoritative prize debit.
-- The shift close already sums cash ledger movements by shift.
DO $migration$
DECLARE
  target regprocedure;
  definition text;
  cash_anchor text:=$old$'cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose='refund'),0),$old$;
  prize_line text:=$new$
    'prize_cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose='prize_payout'),0),$new$;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'public.cashier_shift_summary_v1(uuid)'::regprocedure,
    'public.cashier_cashflow_range_v1(uuid,timestamptz,timestamptz)'::regprocedure
  ] LOOP
    definition:=pg_get_functiondef(target);
    IF length(definition)-length(replace(definition,cash_anchor,''))<>length(cash_anchor) THEN
      RAISE EXCEPTION 'cashier_prize_drawer_summary_definition_drift: %',target;
    END IF;
    EXECUTE replace(definition,cash_anchor,cash_anchor||prize_line);
  END LOOP;
END $migration$;

-- The original K04 manual-bank writer is byte-identical to canonical355.
-- Reorder only the final CHECK to the audited prize-then355 expression.
-- This keeps every old movement branch and rejects mixed manual/prize sources.
ALTER TABLE public.cashier_buyin_movements DROP CONSTRAINT cashier_movement_shape;
ALTER TABLE public.cashier_buyin_movements ADD CONSTRAINT cashier_movement_shape CHECK ((((((purpose = ANY (ARRAY['buyin'::text, 'refund'::text, 'drawer_adjustment'::text])) AND (prize_payment_id IS NULL) AND (((purpose = 'drawer_adjustment'::text) AND (method = 'cash'::text) AND (shift_id IS NOT NULL) AND (registration_id IS NULL) AND (bank_transaction_id IS NULL)) OR ((purpose = 'buyin'::text) AND (direction = 'in'::text) AND (registration_id IS NOT NULL) AND (refund_id IS NULL) AND (((method = 'cash'::text) AND (shift_id IS NOT NULL) AND (bank_transaction_id IS NULL)) OR ((method = 'bank'::text) AND (bank_transaction_id IS NOT NULL) AND (shift_id IS NULL)))) OR ((purpose = 'refund'::text) AND (direction = 'out'::text) AND (registration_id IS NOT NULL) AND (refund_id IS NOT NULL) AND (bank_transaction_id IS NULL) AND (((method = 'cash'::text) AND (shift_id IS NOT NULL)) OR ((method = 'bank'::text) AND (shift_id IS NULL)))))) OR ((purpose = 'prize_payout'::text) AND (prize_payment_id IS NOT NULL) AND (tournament_id IS NOT NULL) AND (method = 'cash'::text) AND (direction = 'out'::text) AND (shift_id IS NOT NULL) AND (registration_id IS NULL) AND (refund_id IS NULL) AND (bank_transaction_id IS NULL) AND (applied_amount = amount))) AND (manual_bank_receipt_id IS NULL)) OR ((manual_bank_receipt_id IS NOT NULL) AND (purpose = 'buyin'::text) AND (direction = 'in'::text) AND (method = 'bank'::text) AND (registration_id IS NOT NULL) AND (tournament_id IS NOT NULL) AND (refund_id IS NULL) AND (shift_id IS NULL) AND (bank_transaction_id IS NULL) AND (prize_payment_id IS NULL))));
DO $post$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_proc WHERE oid='private.cashier_record_prize_drawer_outflow_v1()'::regprocedure
   AND proowner='postgres'::regrole AND prosecdef AND proconfig=ARRAY['search_path=""']::text[]
   AND proacl::text='{postgres=X/postgres}')
 THEN RAISE EXCEPTION 'finance_prize_manual_parent_new_function_authority_drift';END IF;
 IF(SELECT md5(pg_get_constraintdef(oid))FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass AND conname='cashier_movement_shape') IS DISTINCT FROM '1966bd7f4ac75fc2b457f9fceaf94ceb'
 OR(SELECT md5(pg_get_constraintdef(oid))FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass AND conname='cashier_buyin_movements_purpose_check') IS DISTINCT FROM 'ac257a85a122fcd124a63e4b58dafa2f'
 THEN RAISE EXCEPTION 'finance_prize_manual_parent_postcondition';END IF;
END $post$;
COMMIT;
