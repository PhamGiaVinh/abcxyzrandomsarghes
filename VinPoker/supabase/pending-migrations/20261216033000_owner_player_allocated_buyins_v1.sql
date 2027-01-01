-- Pending after 20261103153245 and V04 paid guards. Read projection only.
-- No receipt, payment, registration, grant or public RPC is rewritten.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
DO $migration$
DECLARE
 target regprocedure := 'private.club_customer_financial_facts_v1(uuid)'::regprocedure;
 original text := replace(pg_get_functiondef(target),chr(13),'');
 before_sql text := $before$  SELECT coalesce(sum(m.applied_amount) FILTER(WHERE m.direction='in' AND m.purpose='buyin'),0),
   coalesce(sum(m.applied_amount) FILTER(WHERE m.direction='out' AND m.purpose='refund'),0),
   coalesce(jsonb_agg(jsonb_build_object('id',m.id,'at',m.created_at,'kind',m.purpose,'amount',m.applied_amount,'method',m.method)
    ORDER BY m.created_at,m.id),'[]') INTO gross,refunds,movements
   FROM public.cashier_buyin_movements m WHERE m.registration_id=r.id AND m.club_id=p_club_id AND m.tournament_id=r.tournament_id;$before$;
 after_sql text := $after$  -- Use only the committed part of each deposit. A return of unapplied cash
  -- is not a refund of a buy-in. Retain the original receipt time and method.
  WITH paid_rows AS (
   SELECT m.id,m.created_at,m.purpose,m.direction,m.applied_amount,m.method
   FROM public.cashier_buyin_movements m
   WHERE m.registration_id=r.id AND m.club_id=p_club_id AND m.tournament_id=r.tournament_id
   UNION ALL
   SELECT m.id,m.created_at,'buyin',m.direction,a.amount,m.method
   FROM private.v04_commits_v1 c
   JOIN private.v04_intents_v1 i ON i.id=c.intent_id
   JOIN private.v04_allocations_v1 a ON a.intent_id=c.intent_id
   JOIN public.cashier_buyin_movements m ON m.id=a.movement_id AND m.v04_intent_id=i.id
   WHERE c.registration_id=r.id AND c.total_pay=r.total_pay
    AND i.club_id=p_club_id AND i.tournament_id=r.tournament_id AND i.player_id=r.player_id
    AND m.club_id=i.club_id AND m.tournament_id=i.tournament_id
    AND m.purpose='buyin_deposit_v2' AND m.direction='in' AND m.registration_id IS NULL
    AND a.amount<=m.amount
  )
  SELECT coalesce(sum(m.applied_amount) FILTER(WHERE m.direction='in' AND m.purpose='buyin'),0),
   coalesce(sum(m.applied_amount) FILTER(WHERE m.direction='out' AND m.purpose='refund'),0),
   coalesce(jsonb_agg(jsonb_build_object('id',m.id,'at',m.created_at,'kind',m.purpose,'amount',m.applied_amount,'method',m.method)
    ORDER BY m.created_at,m.id),'[]') INTO gross,refunds,movements
   FROM paid_rows m;
  IF EXISTS (SELECT 1 FROM private.v04_commits_v1 c WHERE c.registration_id=r.id)
    AND gross IS DISTINCT FROM private.v04_registration_paid_v1(r.id) THEN
   RAISE EXCEPTION 'owner_player_allocation_mismatch' USING ERRCODE='23514';
  END IF;$after$;
BEGIN
 before_sql:=replace(before_sql,chr(13),'');
 after_sql:=replace(after_sql,chr(13),'');
 IF current_user<>'postgres' OR md5(original)<>'1add86452a6f5bb0d95585a73ba75869'
    OR array_length(string_to_array(original,before_sql),1)<>2 THEN
  RAISE EXCEPTION 'owner_player_finance_catalog_drift';
 END IF;
 IF md5(replace(pg_get_functiondef('private.v04_registration_paid_v1(uuid)'::regprocedure),chr(13),''))
     <>'39848a6c5466b391af322869bebeee05' THEN
  RAISE EXCEPTION 'owner_player_paid_guard_drift';
 END IF;
 EXECUTE replace(original,before_sql,after_sql);
 IF replace(pg_get_functiondef(target),chr(13),'') IS DISTINCT FROM replace(original,before_sql,after_sql)
    OR has_function_privilege('authenticated',target,'EXECUTE')
    OR has_function_privilege('anon',target,'EXECUTE') THEN
  RAISE EXCEPTION 'owner_player_finance_postcondition';
 END IF;
END $migration$;
COMMIT;
