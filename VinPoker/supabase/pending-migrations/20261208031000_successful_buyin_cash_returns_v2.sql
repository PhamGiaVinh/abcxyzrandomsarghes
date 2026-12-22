-- WIP V04 explicit CASH returns. Bank unapplied funds remain reconciliation liabilities.
-- No production approval. No synthetic income or changes to original receipt/allocation.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $parent$ BEGIN
 IF current_user<>'postgres' OR to_regclass('private.v04_cash_return_requests_v1') IS NOT NULL
 OR to_regclass('private.v04_cash_return_splits_v1') IS NOT NULL
 OR to_regprocedure('public.cashier_return_unallocated_cash_v2(uuid,bigint,uuid,text,text,text)') IS NOT NULL
 OR to_regprocedure('private.v04_cash_return_conservation_v1()') IS NOT NULL THEN RAISE EXCEPTION 'v04_cash_return_namespace_drift';END IF;
 IF md5(replace(pg_get_functiondef('private.v04_intent_receipt_v1(uuid)'::regprocedure),chr(13),''))<>'edd376b6a78311f7e67b608f9d7db435' THEN RAISE EXCEPTION 'v04_cash_return_function_parent_drift';END IF;
 IF md5(replace(pg_get_functiondef('private.v04_conservation_v1()'::regprocedure),chr(13),''))<>'d9dde85565d525dbe0c2a9834d030eaf' THEN RAISE EXCEPTION 'v04_cash_return_function_parent_drift';END IF;
 IF md5(replace(pg_get_functiondef('private.v04_funding_summary_v1(uuid,timestamptz,timestamptz,uuid)'::regprocedure),chr(13),''))<>'ffd29b61aeb0e9b5ebdb03ae0df4cd19' THEN RAISE EXCEPTION 'v04_cash_return_function_parent_drift';END IF;
 IF md5(replace(pg_get_functiondef('public.cashier_shift_summary_v1(uuid)'::regprocedure),chr(13),''))<>'d6e588193eab4170468fc056baac6bac' THEN RAISE EXCEPTION 'v04_cash_return_function_parent_drift';END IF;
 IF md5(replace(pg_get_functiondef('public.cashier_cashflow_range_v1(uuid,timestamptz,timestamptz)'::regprocedure),chr(13),''))<>'deb9e37d8b77e542e271cb2fbe00c72a' THEN RAISE EXCEPTION 'v04_cash_return_function_parent_drift';END IF;
 IF (SELECT md5(pg_get_constraintdef(oid)) FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass AND conname='cashier_movement_shape') IS DISTINCT FROM 'e07ba44002cca69314e5f42e44351b35'
 OR (SELECT md5(pg_get_constraintdef(oid)) FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass AND conname='cashier_buyin_movements_purpose_check') IS DISTINCT FROM '2a5f4bb5ed4969e74e7a69670946f352' THEN RAISE EXCEPTION 'v04_cash_return_movement_parent_drift';END IF;
END $parent$;
ALTER TABLE public.cashier_buyin_movements DROP CONSTRAINT cashier_buyin_movements_purpose_check;
ALTER TABLE public.cashier_buyin_movements ADD CONSTRAINT cashier_buyin_movements_purpose_check
 CHECK(purpose IN('buyin','refund','drawer_adjustment','buyin_deposit_v2','buyin_deposit_return_v2'));
ALTER TABLE public.cashier_buyin_movements DROP CONSTRAINT cashier_movement_shape;
ALTER TABLE public.cashier_buyin_movements ADD CONSTRAINT cashier_movement_shape CHECK(
 (v04_intent_id IS NULL AND (
  (purpose='drawer_adjustment' AND method='cash' AND shift_id IS NOT NULL AND registration_id IS NULL AND bank_transaction_id IS NULL)
  OR(purpose='buyin' AND direction='in' AND registration_id IS NOT NULL AND refund_id IS NULL AND
   ((method='cash' AND shift_id IS NOT NULL AND bank_transaction_id IS NULL) OR(method='bank' AND bank_transaction_id IS NOT NULL AND shift_id IS NULL)))
  OR(purpose='refund' AND direction='out' AND registration_id IS NOT NULL AND refund_id IS NOT NULL AND bank_transaction_id IS NULL AND
   ((method='cash' AND shift_id IS NOT NULL) OR(method='bank' AND shift_id IS NULL)))
 )) OR(purpose='buyin_deposit_v2' AND direction='in' AND v04_intent_id IS NOT NULL AND registration_id IS NULL
  AND refund_id IS NULL AND applied_amount=0 AND ((method='cash' AND shift_id IS NOT NULL AND bank_transaction_id IS NULL)
   OR(method='bank' AND shift_id IS NULL AND bank_transaction_id IS NOT NULL)))
 OR(purpose='buyin_deposit_return_v2' AND direction='out' AND method='cash' AND v04_intent_id IS NOT NULL
  AND registration_id IS NULL AND refund_id IS NULL AND bank_transaction_id IS NULL AND shift_id IS NOT NULL AND applied_amount=0)
);
CREATE TABLE private.v04_cash_return_requests_v1(
 club_id uuid NOT NULL REFERENCES public.clubs(id),request_id uuid NOT NULL,
 intent_id uuid NOT NULL REFERENCES private.v04_intents_v1(id),
 return_movement_id uuid NOT NULL UNIQUE REFERENCES public.cashier_buyin_movements(id),
 amount bigint NOT NULL CHECK(amount>0),action text NOT NULL CHECK(action IN('return_surplus','cancel_intent')),
 reason text NOT NULL CHECK(length(btrim(reason))>=8),evidence text NOT NULL CHECK(length(btrim(evidence))>=8),
 actor_id uuid NOT NULL,PRIMARY KEY(club_id,request_id)
);
CREATE TABLE private.v04_cash_return_splits_v1(
 return_movement_id uuid NOT NULL REFERENCES private.v04_cash_return_requests_v1(return_movement_id),
 source_movement_id uuid NOT NULL REFERENCES public.cashier_buyin_movements(id),
 amount bigint NOT NULL CHECK(amount>0),PRIMARY KEY(return_movement_id,source_movement_id)
);
ALTER TABLE private.v04_cash_return_requests_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.v04_cash_return_splits_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.v04_cash_return_requests_v1,private.v04_cash_return_splits_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER v04_cash_return_request_immutable_v1 BEFORE UPDATE OR DELETE ON private.v04_cash_return_requests_v1
 FOR EACH ROW EXECUTE FUNCTION private.v04_immutable_v1();
CREATE TRIGGER v04_cash_return_split_immutable_v1 BEFORE UPDATE OR DELETE ON private.v04_cash_return_splits_v1
 FOR EACH ROW EXECUTE FUNCTION private.v04_immutable_v1();

CREATE FUNCTION private.v04_cash_return_conservation_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE key uuid;q private.v04_cash_return_requests_v1%ROWTYPE;
 m public.cashier_buyin_movements%ROWTYPE;i private.v04_intents_v1%ROWTYPE;
BEGIN
 IF TG_TABLE_SCHEMA='public' THEN key:=NEW.id;ELSE key:=NEW.return_movement_id;END IF;
 SELECT * INTO q FROM private.v04_cash_return_requests_v1 WHERE return_movement_id=key;
 IF NOT FOUND THEN RAISE EXCEPTION 'v04_return_request_missing' USING ERRCODE='23514';END IF;
 SELECT * INTO m FROM public.cashier_buyin_movements WHERE id=key;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=q.intent_id;
 IF m.v04_intent_id IS DISTINCT FROM i.id OR m.club_id IS DISTINCT FROM i.club_id
 OR q.club_id IS DISTINCT FROM i.club_id OR m.tournament_id IS DISTINCT FROM i.tournament_id
 OR m.actor_id IS DISTINCT FROM q.actor_id OR m.amount IS DISTINCT FROM q.amount
 OR m.method<>'cash' OR m.direction<>'out' OR m.purpose<>'buyin_deposit_return_v2'
 OR (SELECT coalesce(sum(s.amount),0) FROM private.v04_cash_return_splits_v1 s WHERE s.return_movement_id=key)<>q.amount
 OR EXISTS(SELECT 1 FROM private.v04_cash_return_splits_v1 s JOIN public.cashier_buyin_movements src ON src.id=s.source_movement_id
  WHERE s.return_movement_id=key AND (src.v04_intent_id IS DISTINCT FROM i.id OR src.club_id IS DISTINCT FROM i.club_id
   OR src.tournament_id IS DISTINCT FROM i.tournament_id OR src.method<>'cash' OR src.direction<>'in' OR src.purpose<>'buyin_deposit_v2'))
 OR EXISTS(SELECT 1 FROM private.v04_cash_return_splits_v1 s JOIN public.cashier_buyin_movements src ON src.id=s.source_movement_id
  WHERE src.v04_intent_id=i.id GROUP BY src.id,src.amount HAVING sum(s.amount)+
   coalesce((SELECT sum(a.amount) FROM private.v04_allocations_v1 a WHERE a.movement_id=src.id),0)>src.amount) THEN
 RAISE EXCEPTION 'v04_cash_return_conservation_violation' USING ERRCODE='23514';END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER v04_cash_return_fact_v1 AFTER INSERT ON public.cashier_buyin_movements
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN(NEW.purpose='buyin_deposit_return_v2')
 EXECUTE FUNCTION private.v04_cash_return_conservation_v1();
CREATE CONSTRAINT TRIGGER v04_cash_return_request_check_v1 AFTER INSERT ON private.v04_cash_return_requests_v1
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.v04_cash_return_conservation_v1();
CREATE CONSTRAINT TRIGGER v04_cash_return_split_check_v1 AFTER INSERT ON private.v04_cash_return_splits_v1
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.v04_cash_return_conservation_v1();

CREATE FUNCTION public.cashier_return_unallocated_cash_v2(p_intent_id uuid,p_amount bigint,p_request_id uuid,
 p_action text,p_reason text,p_evidence text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();i private.v04_intents_v1%ROWTYPE;t public.tournaments%ROWTYPE;
 prior private.v04_cash_return_requests_v1%ROWTYPE;has_commit boolean;available bigint;remaining bigint;part bigint;
 shift uuid;movement uuid;src record;balance bigint;
BEGIN
 IF actor IS NULL OR p_request_id IS NULL THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 IF p_amount IS NULL OR p_amount<=0 OR p_amount>9007199254740991 OR p_action IS NULL
 OR p_action NOT IN('return_surplus','cancel_intent') OR length(btrim(coalesce(p_reason,'')))<8
 OR length(btrim(coalesce(p_evidence,'')))<8 THEN RETURN jsonb_build_object('ok',false,'error','invalid_request');END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('v04-return:'||p_request_id::text,0));
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=p_intent_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'error','intent_not_found');END IF;
 SELECT * INTO t FROM public.tournaments WHERE id=i.tournament_id FOR UPDATE;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=p_intent_id FOR UPDATE;
 IF i.club_id IS DISTINCT FROM t.club_id OR NOT public.is_club_cashier(actor,i.club_id) THEN
 RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 SELECT * INTO prior FROM private.v04_cash_return_requests_v1 WHERE club_id=i.club_id AND request_id=p_request_id;
 IF FOUND THEN
  IF prior.intent_id IS DISTINCT FROM i.id OR prior.amount<>p_amount OR prior.action<>p_action
   OR prior.reason<>btrim(p_reason) OR prior.evidence<>btrim(p_evidence) OR prior.actor_id<>actor THEN
   RETURN jsonb_build_object('ok',false,'error','request_conflict');END IF;
  RETURN private.v04_intent_receipt_v1(i.id)||jsonb_build_object('replayed',true,'return_movement_id',prior.return_movement_id);
 END IF;
 has_commit:=EXISTS(SELECT 1 FROM private.v04_commits_v1 WHERE intent_id=i.id);
 IF (has_commit AND p_action<>'return_surplus') OR (NOT has_commit AND p_action<>'cancel_intent')
 OR (NOT has_commit AND i.status NOT IN('open','funding','needs_review')) THEN
 RETURN jsonb_build_object('ok',false,'error','return_action_conflict');END IF;
 SELECT coalesce(sum(m.amount-coalesce((SELECT sum(a.amount) FROM private.v04_allocations_v1 a WHERE a.movement_id=m.id),0)
  -coalesce((SELECT sum(s.amount) FROM private.v04_cash_return_splits_v1 s WHERE s.source_movement_id=m.id),0)),0)
 INTO available FROM public.cashier_buyin_movements m WHERE m.v04_intent_id=i.id AND m.purpose='buyin_deposit_v2' AND m.method='cash' AND m.direction='in';
 IF p_amount>available THEN RETURN jsonb_build_object('ok',false,'error','amount_exceeds_unallocated_cash','available',available);END IF;
 SELECT id INTO shift FROM public.cashier_till_shifts WHERE club_id=i.club_id AND closed_at IS NULL FOR UPDATE;
 IF shift IS NULL THEN RETURN jsonb_build_object('ok',false,'error','shift_not_open');END IF;
 IF NOT public.is_club_cashier(actor,i.club_id) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,v04_intent_id,shift_id,direction,method,purpose,
  amount,applied_amount,actor_id,idempotency_key,reason)
 VALUES(i.club_id,i.tournament_id,i.id,shift,'out','cash','buyin_deposit_return_v2',p_amount,0,actor,'v04returncash:'||p_request_id::text,btrim(p_reason)) RETURNING id INTO movement;
 INSERT INTO private.v04_cash_return_requests_v1(club_id,request_id,intent_id,return_movement_id,amount,action,reason,evidence,actor_id)
 VALUES(i.club_id,p_request_id,i.id,movement,p_amount,p_action,btrim(p_reason),btrim(p_evidence),actor);
 remaining:=p_amount;
 FOR src IN SELECT m.id,m.amount-coalesce((SELECT sum(a.amount) FROM private.v04_allocations_v1 a WHERE a.movement_id=m.id),0)
  -coalesce((SELECT sum(s.amount) FROM private.v04_cash_return_splits_v1 s WHERE s.source_movement_id=m.id),0) AS available
  FROM public.cashier_buyin_movements m WHERE m.v04_intent_id=i.id AND m.purpose='buyin_deposit_v2' AND m.method='cash'
  AND m.direction='in' ORDER BY m.created_at,m.id LOOP
  EXIT WHEN remaining=0;part:=least(remaining,src.available);
  IF part>0 THEN INSERT INTO private.v04_cash_return_splits_v1 VALUES(movement,src.id,part);remaining:=remaining-part;END IF;
 END LOOP;
 IF remaining<>0 THEN RAISE EXCEPTION 'v04_cash_return_insufficient_source' USING ERRCODE='23514';END IF;
 IF NOT has_commit THEN
  SELECT coalesce(sum(CASE WHEN purpose='buyin_deposit_v2' THEN amount ELSE -amount END),0) INTO balance
  FROM public.cashier_buyin_movements WHERE v04_intent_id=i.id AND purpose IN('buyin_deposit_v2','buyin_deposit_return_v2');
  UPDATE private.v04_intents_v1 SET status=CASE WHEN balance=0 THEN 'cancelled' ELSE 'needs_review' END WHERE id=i.id;
 END IF;
 RETURN private.v04_intent_receipt_v1(i.id)||jsonb_build_object('replayed',false,'return_movement_id',movement);
END $$;
REVOKE ALL ON FUNCTION private.v04_cash_return_conservation_v1() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.cashier_return_unallocated_cash_v2(uuid,bigint,uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cashier_return_unallocated_cash_v2(uuid,bigint,uuid,text,text,text) TO authenticated;
CREATE OR REPLACE FUNCTION private.v04_intent_receipt_v1(p_intent_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT jsonb_build_object('ok',true,'workflow','v04_funding_v2','intent_id',i.id,'club_id',i.club_id,
 'tournament_id',i.tournament_id,'player_id',i.player_id,'reference_code',i.reference_code,'quote',i.quote,
 'quote_hash',i.quote_hash,'status',i.status,'expires_at',i.expires_at,
 'accepted',EXISTS(SELECT 1 FROM private.v04_quote_acceptance_v1 a WHERE a.intent_id=i.id AND a.quote_hash=i.quote_hash AND a.player_id=i.player_id),
 'received',f.received,'applied',coalesce(c.total_pay,0),'unallocated',f.received-coalesce(c.total_pay,0)-cash_return.amount,'returned_unallocated_amount',cash_return.amount,'net_received',f.received-cash_return.amount-returned.amount,
 'registration_id',c.registration_id,'free_rake_awarded',coalesce(c.free_rake_awarded,false),
 'registration_status',r.status,'refund_status',refund.status,
 'refunded_amount',returned.amount,'net_applied',coalesce(c.total_pay,0)-returned.amount,
 'admission_state',CASE WHEN c.intent_id IS NULL THEN 'not_committed' ELSE 'committed' END)
 FROM private.v04_intents_v1 i LEFT JOIN private.v04_commits_v1 c ON c.intent_id=i.id
 LEFT JOIN public.tournament_registrations r ON r.id=c.registration_id
 LEFT JOIN public.cashier_refund_requests refund ON refund.registration_id=c.registration_id
 CROSS JOIN LATERAL(SELECT coalesce(sum(m.amount),0) AS amount FROM public.cashier_buyin_movements m
 WHERE m.registration_id=c.registration_id AND m.purpose='refund' AND m.direction='out') returned
 CROSS JOIN LATERAL(SELECT coalesce(sum(m.amount),0) received FROM public.cashier_buyin_movements m
 WHERE m.v04_intent_id=i.id AND m.purpose='buyin_deposit_v2' AND m.direction='in') f CROSS JOIN LATERAL(SELECT coalesce(sum(m.amount),0) AS amount FROM public.cashier_buyin_movements m
 WHERE m.v04_intent_id=i.id AND m.purpose='buyin_deposit_return_v2' AND m.direction='out') cash_return WHERE i.id=p_intent_id;
$function$
;

CREATE OR REPLACE FUNCTION private.v04_conservation_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE k uuid:=NEW.intent_id;c private.v04_commits_v1%ROWTYPE;i private.v04_intents_v1%ROWTYPE;
 r public.tournament_registrations%ROWTYPE;
BEGIN
 SELECT * INTO c FROM private.v04_commits_v1 WHERE intent_id=k;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=k;
 SELECT * INTO r FROM public.tournament_registrations WHERE id=c.registration_id;
 IF r.club_id IS DISTINCT FROM i.club_id OR r.tournament_id IS DISTINCT FROM i.tournament_id
 OR r.player_id IS DISTINCT FROM i.player_id OR r.total_pay IS DISTINCT FROM c.total_pay
 OR r.used_free_rake IS DISTINCT FROM c.free_rake_awarded
 OR c.total_pay>(i.quote->>'maximum_total')::bigint
 OR (SELECT coalesce(sum(a.amount),0) FROM private.v04_allocations_v1 a WHERE a.intent_id=k)<>c.total_pay
 OR EXISTS(SELECT 1 FROM private.v04_allocations_v1 a JOIN public.cashier_buyin_movements m ON m.id=a.movement_id
  WHERE a.intent_id=k AND (m.v04_intent_id IS DISTINCT FROM k OR m.club_id IS DISTINCT FROM i.club_id
   OR m.tournament_id IS DISTINCT FROM i.tournament_id OR m.purpose<>'buyin_deposit_v2'
   OR m.direction<>'in' OR a.amount+coalesce((SELECT sum(s.amount) FROM private.v04_cash_return_splits_v1 s WHERE s.source_movement_id=m.id),0)>m.amount)) THEN
 RAISE EXCEPTION 'v04_allocation_conservation_violation' USING ERRCODE='23514';END IF;
 RETURN NULL;
END $function$
;

CREATE OR REPLACE FUNCTION private.v04_funding_summary_v1(p_club_id uuid, p_from timestamp with time zone, p_to timestamp with time zone, p_shift_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 WITH receipts AS MATERIALIZED(
  SELECT m.id,m.amount,m.method,m.created_at,m.shift_id,
   CASE WHEN p_shift_id IS NULL THEN m.created_at>=p_from
    ELSE (m.method='cash' AND m.shift_id=p_shift_id) OR (m.method='bank' AND m.created_at>=p_from) END AS is_flow
  FROM public.cashier_buyin_movements m WHERE m.club_id=p_club_id AND m.purpose='buyin_deposit_v2'
   AND m.direction='in' AND m.created_at<p_to
 ), applied AS MATERIALIZED(
  SELECT a.amount,m.method,c.committed_at,
   c.committed_at>=p_from AND (p_shift_id IS NULL OR (m.method='cash' AND m.shift_id=p_shift_id)
    OR (m.method='bank' AND m.created_at>=p_from)) AS is_flow
  FROM private.v04_allocations_v1 a JOIN receipts m ON m.id=a.movement_id
   JOIN private.v04_commits_v1 c ON c.intent_id=a.intent_id WHERE c.committed_at<p_to
 ), returned AS MATERIALIZED(
  SELECT m.amount,m.method,m.registration_id,
   CASE WHEN p_shift_id IS NULL THEN m.created_at>=p_from
    ELSE (m.method='cash' AND m.shift_id=p_shift_id) OR (m.method='bank' AND m.created_at>=p_from) END AS is_flow
  FROM public.cashier_buyin_movements m JOIN private.v04_commits_v1 c ON c.registration_id=m.registration_id
  WHERE m.club_id=p_club_id AND m.purpose='refund' AND m.direction='out' AND m.created_at<p_to
 ), cash_returns AS MATERIALIZED(
 SELECT m.amount,CASE WHEN p_shift_id IS NULL THEN m.created_at>=p_from ELSE m.shift_id=p_shift_id END AS is_flow
 FROM public.cashier_buyin_movements m WHERE m.club_id=p_club_id AND m.purpose='buyin_deposit_return_v2'
 AND m.direction='out' AND m.method='cash' AND m.created_at<p_to
 )
 SELECT jsonb_build_object('flow_scope',CASE WHEN p_shift_id IS NULL THEN 'club_range' ELSE 'shift' END,
  'balance_scope','club','as_of',p_to,
  'received_cash_in_period',coalesce((SELECT sum(amount) FROM receipts WHERE is_flow AND method='cash'),0),
  'received_bank_in_period',coalesce((SELECT sum(amount) FROM receipts WHERE is_flow AND method='bank'),0),
  'applied_in_period',coalesce((SELECT sum(amount) FROM applied WHERE is_flow),0),
  'refunded_cash_in_period',coalesce((SELECT sum(amount) FROM returned WHERE is_flow AND method='cash'),0),
  'refunded_bank_in_period',coalesce((SELECT sum(amount) FROM returned WHERE is_flow AND method='bank'),0),
  'returned_unapplied_cash_in_period',coalesce((SELECT sum(amount) FROM cash_returns WHERE is_flow),0),'returned_unapplied_cash_at_end',coalesce((SELECT sum(amount) FROM cash_returns),0),'unapplied_cash_at_end',coalesce((SELECT sum(amount) FROM receipts WHERE method='cash'),0)-coalesce((SELECT sum(amount) FROM applied WHERE method='cash'),0)-coalesce((SELECT sum(amount) FROM cash_returns),0),
  'unapplied_bank_at_end',coalesce((SELECT sum(amount) FROM receipts WHERE method='bank'),0)-coalesce((SELECT sum(amount) FROM applied WHERE method='bank'),0),
  'applied_at_end',coalesce((SELECT sum(amount) FROM applied),0),
  'refunded_at_end',coalesce((SELECT sum(amount) FROM returned),0),
  'net_applied_at_end',coalesce((SELECT sum(amount) FROM applied),0)-coalesce((SELECT sum(amount) FROM returned),0),
  'paid_waiting_at_end',coalesce((SELECT sum(c.total_pay-coalesce((SELECT sum(x.amount) FROM returned x WHERE x.registration_id=c.registration_id),0))
   FROM private.v04_commits_v1 c JOIN private.v04_intents_v1 i ON i.id=c.intent_id
    JOIN public.tournament_registrations r ON r.id=c.registration_id
   WHERE i.club_id=p_club_id AND c.committed_at<p_to AND (r.confirmed_at IS NULL OR r.confirmed_at>=p_to)),0));
$function$
;

CREATE OR REPLACE FUNCTION public.cashier_shift_summary_v1(p_shift_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid:=auth.uid(); v_shift public.cashier_till_shifts%ROWTYPE; v_totals jsonb;
BEGIN
  SELECT * INTO v_shift FROM public.cashier_till_shifts WHERE id=p_shift_id;
  IF NOT FOUND OR v_actor IS NULL OR NOT public.is_club_cashier(v_actor,v_shift.club_id) THEN
    RETURN jsonb_build_object('ok',false,'error','actor_not_allowed'); END IF;
  SELECT jsonb_build_object(
    'cash_in',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='in' AND purpose IN('buyin','buyin_deposit_v2')),0),
    'cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose IN('refund','buyin_deposit_return_v2')),0),
    'bank_in',coalesce(sum(amount) FILTER (WHERE method='bank' AND direction='in' AND purpose IN('buyin','buyin_deposit_v2')),0),
    'bank_out',coalesce(sum(amount) FILTER (WHERE method='bank' AND direction='out' AND purpose='refund'),0),
    'unallocated_bank',coalesce(sum(amount-applied_amount) FILTER (WHERE method='bank' AND direction='in' AND purpose='buyin'),0),
    'cash_adjustments',coalesce(sum(CASE WHEN direction='in' THEN amount ELSE -amount END)
      FILTER (WHERE purpose='drawer_adjustment'),0),
    'movement_count',count(*)) INTO v_totals
  FROM public.cashier_buyin_movements m
  WHERE m.club_id=v_shift.club_id AND (
    (m.method='cash' AND m.shift_id=v_shift.id)
    OR (m.method='bank' AND m.created_at>=v_shift.opened_at
      AND (v_shift.closed_at IS NULL OR m.created_at<v_shift.closed_at))
  );
  RETURN jsonb_build_object('ok',true,'shift_id',v_shift.id,'club_id',v_shift.club_id,
    'opened_at',v_shift.opened_at,'closed_at',v_shift.closed_at,
    'opening_cash',v_shift.opening_cash,'expected_cash',v_shift.expected_cash,
    'counted_cash',v_shift.counted_cash,'variance_cash',v_shift.variance_cash,
    'totals',v_totals,'v04_funding',private.v04_funding_summary_v1(v_shift.club_id,v_shift.opened_at,coalesce(v_shift.closed_at,statement_timestamp()),v_shift.id));
END $function$
;

CREATE OR REPLACE FUNCTION public.cashier_cashflow_range_v1(p_club_id uuid, p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid:=auth.uid(); v_cash jsonb; v_entries jsonb; v_variance bigint;
  v_adjustments bigint;
  v_unmatched_verified_bank bigint;
BEGIN
  IF v_actor IS NULL OR p_club_id IS NULL OR p_from IS NULL OR p_to IS NULL OR p_from>=p_to
    OR p_to-p_from>interval '400 days' THEN
    RETURN jsonb_build_object('ok',false,'error','invalid_request'); END IF;
  IF NOT (public.is_club_cashier(v_actor,p_club_id)
    OR EXISTS(SELECT 1 FROM public.club_accountants a WHERE a.club_id=p_club_id AND a.user_id=v_actor)
    OR EXISTS(SELECT 1 FROM public.user_roles u WHERE u.user_id=v_actor AND u.role='super_admin')) THEN
    RETURN jsonb_build_object('ok',false,'error','actor_not_allowed'); END IF;
  SELECT jsonb_build_object(
    'cash_in',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='in' AND purpose IN('buyin','buyin_deposit_v2')),0),
    'cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose IN('refund','buyin_deposit_return_v2')),0),
    'bank_in',coalesce(sum(amount) FILTER (WHERE method='bank' AND direction='in' AND purpose IN('buyin','buyin_deposit_v2')),0),
    'bank_out',coalesce(sum(amount) FILTER (WHERE method='bank' AND direction='out' AND purpose='refund'),0),
    'unallocated_bank',coalesce(sum(amount-applied_amount) FILTER (WHERE method='bank' AND direction='in' AND purpose='buyin'),0))
    INTO v_cash FROM public.cashier_buyin_movements
     WHERE club_id=p_club_id AND created_at>=p_from AND created_at<p_to;
  SELECT coalesce(sum(b.amount),0) INTO v_unmatched_verified_bank
    FROM public.bank_transactions b
    WHERE b.provider='sepay' AND b.status='unmatched' AND b.transfer_type='in'
      AND b.api_verified_at IS NOT NULL AND b.amount>0
      AND coalesce(b.occurred_at,b.created_at)>=p_from
      AND coalesce(b.occurred_at,b.created_at)<p_to
      AND EXISTS(SELECT 1 FROM public.platform_bank_accounts a
        WHERE a.account_number=b.account_number AND a.club_id=p_club_id AND a.is_active)
      AND NOT EXISTS(SELECT 1 FROM public.platform_bank_accounts a
        WHERE a.account_number=b.account_number AND a.club_id IS DISTINCT FROM p_club_id
          AND a.club_id IS NOT NULL AND a.is_active)
      AND NOT EXISTS(SELECT 1 FROM public.cashier_buyin_movements m
        WHERE m.bank_transaction_id=b.id);
  WITH events AS (
    -- Payment is cash flow; allocation happens only after a seat/entry is
    -- confirmed. Paid registrations waiting for a table remain unallocated.
    SELECT r.id,r.buy_in,r.price_snapshot,r.confirmed_at AS event_at,1 AS sign
      FROM public.tournament_registrations r
      WHERE r.club_id=p_club_id AND r.cashier_paid_at IS NOT NULL
        AND r.confirmed_at>=p_from AND r.confirmed_at<p_to
    UNION ALL
    SELECT r.id,r.buy_in,r.price_snapshot,f.paid_at,-1
      FROM public.cashier_refund_requests f
      JOIN public.tournament_registrations r ON r.id=f.registration_id
      WHERE f.club_id=p_club_id AND f.status='paid' AND r.confirmed_at IS NOT NULL
        AND f.paid_at>=p_from AND f.paid_at<p_to
  )
  SELECT jsonb_build_object('prize_delta',coalesce(sum(sign*buy_in),0),
    'fees_delta',coalesce(sum(sign*((price_snapshot->>'rake')::bigint
      +(price_snapshot->>'service_fee')::bigint+(price_snapshot->>'platform_fee')::bigint))
      FILTER (WHERE price_snapshot ?& array['rake','service_fee','platform_fee']),0),
    'unclassified_entries',count(DISTINCT id) FILTER
      (WHERE price_snapshot IS NULL OR NOT (price_snapshot ?& array['rake','service_fee','platform_fee'])))
    INTO v_entries FROM events;
  SELECT coalesce(sum(variance_cash),0) INTO v_variance FROM public.cashier_till_shifts
    WHERE club_id=p_club_id AND closed_at>=p_from AND closed_at<p_to;
  SELECT coalesce(sum(CASE WHEN direction='in' THEN amount ELSE -amount END),0)
    INTO v_adjustments FROM public.cashier_buyin_movements
    WHERE club_id=p_club_id AND purpose='drawer_adjustment'
      AND created_at>=p_from AND created_at<p_to;
  RETURN jsonb_build_object('ok',true,'club_id',p_club_id,'from',p_from,'to',p_to,
    'cash_flow',v_cash,'unmatched_verified_bank',v_unmatched_verified_bank,
    'entry_allocation',v_entries,'closed_shift_variance',v_variance,
    'drawer_adjustments',v_adjustments,'v04_funding',private.v04_funding_summary_v1(p_club_id,p_from,p_to,NULL));
END $function$
;
COMMIT;
