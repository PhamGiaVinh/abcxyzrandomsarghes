-- CLI scaffold20261201180604; checked forward386 after385.
-- CRITICAL: caller-bound refund intent and stable proof. Money changes delegate
-- to385; the existing refund ID remains the global business idempotency key.
-- Read/focus/reload never dispatches a payment. No new financial history table.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $guard$ BEGIN
 IF current_user<>'postgres'
 OR to_regprocedure('public.resolve_cashier_refund_v2(uuid,jsonb,text)') IS NOT NULL
 OR (SELECT md5(replace(prosrc,E'\r','')) FROM pg_proc WHERE oid='public.cashier_floor_clear_refund_v1(uuid)'::regprocedure) IS DISTINCT FROM '2b642547e99a0802cd61cc69a4c0992d'
 OR (SELECT md5(replace(prosrc,E'\r','')) FROM pg_proc WHERE oid='public.cashier_complete_refund_v1(uuid,bigint,bigint,text,text)'::regprocedure) IS DISTINCT FROM 'e68dbd09a76dab380b133a9358c6eece'
 THEN RAISE EXCEPTION 'cashier_refund386_catalog_drift';END IF;
END $guard$;

CREATE FUNCTION public.resolve_cashier_refund_v2(p_actor_id uuid,p_intent jsonb,p_action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE actor uuid:=auth.uid();club uuid;tour uuid;registration uuid;refund uuid;shift uuid;
 amount bigint;cash bigint;bank bigint;envelope jsonb;observed jsonb;proof jsonb;reply jsonb;
 saved public.cashier_refund_requests%ROWTYPE;matched boolean;has_outflow boolean;
BEGIN
 IF actor IS NULL OR actor IS DISTINCT FROM p_actor_id THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 IF p_action IS NULL OR p_action NOT IN('read','pay') OR jsonb_typeof(p_intent) IS DISTINCT FROM 'object' THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_request');END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_intent))<>10
 OR NOT p_intent ?& ARRAY['club_id','tournament_id','registration_id','refund_id','amount','cash_amount','bank_amount','shift_id','bank_reference','evidence']
 OR EXISTS(SELECT 1 FROM unnest(ARRAY['club_id','tournament_id','registration_id','refund_id']) k
   WHERE jsonb_typeof(p_intent->k) IS DISTINCT FROM 'string' OR coalesce(p_intent->>k,'')!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
 OR EXISTS(SELECT 1 FROM unnest(ARRAY['amount','cash_amount','bank_amount']) k
   WHERE jsonb_typeof(p_intent->k) IS DISTINCT FROM 'number' OR coalesce(p_intent->>k,'')!~'^[0-9]{1,16}$')
 OR jsonb_typeof(p_intent->'evidence') IS DISTINCT FROM 'string'
 OR length(btrim(p_intent->>'evidence')) NOT BETWEEN 8 AND 500
 THEN RETURN jsonb_build_object('ok',false,'error','invalid_request');END IF;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY['amount','cash_amount','bank_amount']) k WHERE (p_intent->>k)::numeric>9007199254740991)
 THEN RETURN jsonb_build_object('ok',false,'error','invalid_request');END IF;
 club:=(p_intent->>'club_id')::uuid;tour:=(p_intent->>'tournament_id')::uuid;
 registration:=(p_intent->>'registration_id')::uuid;refund:=(p_intent->>'refund_id')::uuid;
 amount:=(p_intent->>'amount')::bigint;cash:=(p_intent->>'cash_amount')::bigint;bank:=(p_intent->>'bank_amount')::bigint;
 IF amount<=0 OR cash::numeric+bank::numeric<>amount OR
  (bank>0 AND (jsonb_typeof(p_intent->'bank_reference') IS DISTINCT FROM 'string' OR length(btrim(p_intent->>'bank_reference')) NOT BETWEEN 4 AND 120)) OR
  (bank=0 AND p_intent->'bank_reference' IS DISTINCT FROM 'null'::jsonb) OR
  (cash=0 AND p_intent->'shift_id' IS DISTINCT FROM 'null'::jsonb) OR
  (cash>0 AND (jsonb_typeof(p_intent->'shift_id') IS DISTINCT FROM 'string' OR coalesce(p_intent->>'shift_id','')!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
 THEN RETURN jsonb_build_object('ok',false,'error','invalid_request');END IF;
 shift:=(p_intent->>'shift_id')::uuid;
 IF NOT public.is_club_cashier(actor,club) THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 envelope:=jsonb_build_object('ok',true,'actor_id',actor,'intent',p_intent);
 IF p_action='pay' THEN
  -- Follow the385 order: refund first. Never acquire a till lock before it.
  SELECT * INTO saved FROM public.cashier_refund_requests r WHERE r.id=refund AND r.club_id=club
   AND r.tournament_id=tour AND r.registration_id=registration FOR UPDATE;
  IF NOT public.is_club_cashier(actor,club) THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
  IF saved.id IS NULL OR saved.amount<>amount THEN RETURN jsonb_build_object('ok',false,'error','refund_context_changed');END IF;
  IF saved.status<>'paid' THEN
   SELECT EXISTS(SELECT 1 FROM public.cashier_buyin_movements x WHERE x.refund_id=refund
    AND x.direction='out' AND x.purpose='refund') INTO has_outflow;
   IF NOT public.is_club_cashier(actor,club) THEN RAISE EXCEPTION 'refund386_actor_revoked' USING ERRCODE='VR386';END IF;
   IF has_outflow THEN RETURN jsonb_build_object('ok',false,'error','refund_proof_unverified');END IF;
   IF cash>0 AND NOT EXISTS(SELECT 1 FROM public.cashier_till_shifts s WHERE s.id=shift AND s.club_id=club AND s.closed_at IS NULL) THEN
    RETURN envelope||jsonb_build_object('status','rejected','error','refund_shift_changed');END IF;
   reply:=public.cashier_complete_refund_v1(refund,cash,bank,p_intent->>'bank_reference',p_intent->>'evidence');
   IF NOT public.is_club_cashier(actor,club) THEN RAISE EXCEPTION 'refund386_actor_revoked' USING ERRCODE='VR386';END IF;
   IF reply->>'ok' IS DISTINCT FROM 'true' THEN
    RETURN envelope||jsonb_build_object('status','rejected','error',coalesce(reply->>'error','refund_not_confirmed'));END IF;
  END IF;
 END IF;
 -- One statement snapshot: paid state and all immutable movements agree even
 -- if another Cashier commits between this call's earlier statements.
 SELECT jsonb_build_object('amount',r.amount,'refund_status',r.status,
  'valid',(r.status IN('requested','floor_cleared') AND m.n=0) OR (r.status='paid' AND r.paid_by IS NOT NULL AND r.paid_at IS NOT NULL
    AND m.n BETWEEN 1 AND 2 AND coalesce(m.valid,false) AND m.total=r.amount),
  'proof',CASE WHEN r.status='paid' THEN jsonb_build_object('refund_id',r.id,'club_id',r.club_id,
   'tournament_id',r.tournament_id,'registration_id',r.registration_id,'reference_code',reg.reference_code,
   'amount',r.amount,'cash_amount',m.cash,'bank_amount',m.bank,'paid_by',r.paid_by,'paid_at',r.paid_at,
   'floor_by',r.floor_by,'floor_at',r.floor_at,'bank_reference',r.bank_reference,'evidence',r.evidence,'movements',m.rows) ELSE NULL END)
 INTO observed FROM public.cashier_refund_requests r
 JOIN public.tournament_registrations reg ON reg.id=r.registration_id AND reg.club_id=r.club_id AND reg.tournament_id=r.tournament_id
 JOIN public.tournaments t ON t.id=r.tournament_id AND t.club_id=r.club_id
 CROSS JOIN LATERAL(SELECT count(*) AS n,coalesce(sum(x.applied_amount),0) AS total,
  coalesce(sum(x.amount) FILTER(WHERE x.method='cash'),0) AS cash,coalesce(sum(x.amount) FILTER(WHERE x.method='bank'),0) AS bank,
  bool_and(x.amount=x.applied_amount AND x.amount>0 AND x.actor_id=r.paid_by AND x.club_id=r.club_id
   AND x.tournament_id=r.tournament_id AND x.registration_id=r.registration_id AND
   ((x.method='bank' AND x.shift_id IS NULL) OR (x.method='cash' AND EXISTS(
    SELECT 1 FROM public.cashier_till_shifts s WHERE s.id=x.shift_id AND s.club_id=r.club_id)))) AS valid,
  coalesce(jsonb_agg(jsonb_build_object('id',x.id,'method',x.method,'amount',x.amount,'shift_id',x.shift_id,'actor_id',x.actor_id) ORDER BY x.method,x.id),'[]') AS rows
  FROM public.cashier_buyin_movements x WHERE x.refund_id=r.id AND x.direction='out' AND x.purpose='refund')m
 WHERE r.id=refund AND r.club_id=club AND r.tournament_id=tour AND r.registration_id=registration;
 -- The proof lookup/aggregate may itself have waited after a valid pay.
 IF NOT public.is_club_cashier(actor,club) THEN RAISE EXCEPTION 'refund386_actor_revoked' USING ERRCODE='VR386';END IF;
 IF observed IS NULL OR observed->>'amount' IS DISTINCT FROM amount::text THEN
  RETURN jsonb_build_object('ok',false,'error','refund_context_changed');END IF;
 IF observed->>'valid' IS DISTINCT FROM 'true' THEN RETURN jsonb_build_object('ok',false,'error','refund_proof_unverified');END IF;
 IF observed->>'refund_status'<>'paid' THEN
  RETURN envelope||jsonb_build_object('status','not_paid','refund_status',observed->>'refund_status');END IF;
 proof:=observed->'proof';
 -- If the current till changed before385 acquired it, roll back the entire
 -- delegated write. A paid historical proof can still be read on any later day.
 IF p_action='pay' AND saved.status<>'paid' AND cash>0 AND EXISTS(
  SELECT 1 FROM jsonb_array_elements(proof->'movements') x WHERE x->>'method'='cash' AND x->>'shift_id' IS DISTINCT FROM shift::text)
 THEN RAISE EXCEPTION 'refund386_shift_changed' USING ERRCODE='VS386';END IF;
 matched:=proof->>'paid_by'=actor::text AND proof->>'cash_amount'=cash::text AND proof->>'bank_amount'=bank::text
  AND coalesce(proof->>'bank_reference','')=btrim(coalesce(p_intent->>'bank_reference',''))
  AND proof->>'evidence'=btrim(p_intent->>'evidence') AND NOT EXISTS(
   SELECT 1 FROM jsonb_array_elements(proof->'movements') x WHERE x->>'method'='cash' AND x->>'shift_id' IS DISTINCT FROM shift::text);
 RETURN envelope||jsonb_build_object('status','paid','matches_intent',matched,'proof',proof);
EXCEPTION WHEN SQLSTATE 'VR386' THEN
 RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');
WHEN SQLSTATE 'VS386' THEN
 RETURN jsonb_build_object('ok',true,'actor_id',actor,'intent',p_intent,'status','rejected','error','refund_shift_changed');
END $fn$;
REVOKE ALL ON FUNCTION public.resolve_cashier_refund_v2(uuid,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.resolve_cashier_refund_v2(uuid,jsonb,text) TO authenticated;
COMMIT;
