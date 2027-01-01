-- Run only on an owned clone of original K04 + finance354/416-420.
-- Existing saved allocations/payments are immutable. All test additions roll back.
BEGIN;
SET LOCAL statement_timeout='30s';
SET LOCAL search_path=public,pg_temp;
SELECT set_config('request.jwt.claim.sub','bff1734b-b84f-47de-9eb4-ba88e19903cd',true);
DO $test$
DECLARE
 club constant uuid := '20050000-0000-4000-8000-000000000011';
 period_start constant timestamptz := '2026-12-01T00:00:00+07:00';
 period_end constant timestamptz := '2026-12-31T23:59:59.999999+07:00';
 saved jsonb; modern jsonb; observed jsonb; old_rows text; new_id uuid := gen_random_uuid();
 cash_id uuid := gen_random_uuid(); linked uuid; candidate jsonb; forged_encoding jsonb;
BEGIN
 SELECT md5(jsonb_agg(to_jsonb(s) ORDER BY id)::text) INTO old_rows
 FROM floor_private.wage_allocation_snapshots_v1 s;
 saved:=public.finance_get_wage_allocation_v1(club,period_start,period_end,1);
 ASSERT saved->>'source_current'='true','NULL-only added cashier link must preserve the original saved source';
 ASSERT saved->'totals'='{"allocated_vnd":400000,"source_cost_vnd":500000,"unallocated_vnd":100000}'::jsonb;
 ASSERT saved->>'revision'='1';
 ASSERT (SELECT md5(jsonb_agg(to_jsonb(s) ORDER BY id)::text) FROM floor_private.wage_allocation_snapshots_v1 s)=old_rows,
  'A read must not recapture or rewrite any saved allocation';

 -- A new capture continues to use the unchanged modern whole-row candidate.
 modern:=public.finance_capture_wage_allocation_v1(club,period_start,period_end,1,gen_random_uuid());
 observed:=public.finance_get_wage_allocation_v1(club,period_start,period_end,2);
 ASSERT observed->>'source_current'='true','Modern NULL-link snapshots must remain current too';
 ASSERT observed->>'source_revision'=modern->>'source_revision';
 ASSERT (observed-'source_current')=modern;

 -- New bank bookkeeping is a rollback-only native fixture, not a provider payment.
 -- Do not update an immutable historical payment or bypass its triggers.
 INSERT INTO public.dealer_pt_wage_payments(id,dealer_id,club_id,amount_vnd,minutes_paid,
  hourly_rate_vnd_snapshot,covered_from,covered_to,paid_at,paid_by,created_by,payment_method,
  idempotency_key,accrual_policy_snapshot)
 SELECT new_id,dealer_id,club_id,7,1,hourly_rate_vnd_snapshot,covered_from,covered_to,paid_at,
  paid_by,created_by,'bank','wage-null-link-test:'||new_id,accrual_policy_snapshot
 FROM public.dealer_pt_wage_payments WHERE club_id=club ORDER BY id LIMIT 1;
 ASSERT FOUND,'K04 payment fixture required';
 observed:=public.finance_get_wage_allocation_v1(club,period_start,period_end,1);
 ASSERT observed->>'source_current'='false','An actual new financial source must invalidate the old allocation';
 ASSERT (observed-'source_current')=(saved-'source_current'),'Stale reads still return the immutable saved allocation';
 observed:=public.finance_get_wage_allocation_v1(club,period_start,period_end,2);
 ASSERT observed->>'source_current'='false','Modern saved sources must also detect a new payment';

 -- Exercise a real non-NULL server-selected link, with normal triggers enabled.
 INSERT INTO public.cashier_tour_settings(club_id,pt_cash_drawer_link_enabled) VALUES(club,true)
 ON CONFLICT(club_id) DO UPDATE SET pt_cash_drawer_link_enabled=true;
 INSERT INTO public.cashier_till_shifts(club_id,opening_cash,opened_by)
 VALUES(club,1000,auth.uid());
 INSERT INTO public.dealer_pt_wage_payments(id,dealer_id,club_id,amount_vnd,minutes_paid,
  hourly_rate_vnd_snapshot,covered_from,covered_to,paid_at,paid_by,created_by,payment_method,
  idempotency_key,accrual_policy_snapshot)
 SELECT cash_id,dealer_id,club_id,7,1,hourly_rate_vnd_snapshot,covered_from,covered_to,paid_at,
  paid_by,created_by,'cash','wage-linked-test:'||cash_id,accrual_policy_snapshot
 FROM public.dealer_pt_wage_payments WHERE club_id=club ORDER BY id LIMIT 1
 RETURNING cashier_shift_id INTO linked;
 ASSERT linked IS NOT NULL,'Native trigger must select the real TEST till';
 modern:=public.finance_capture_wage_allocation_v1(club,period_start,period_end,2,gen_random_uuid());
 observed:=public.finance_get_wage_allocation_v1(club,period_start,period_end,3);
 ASSERT observed->>'source_current'='true','Modern non-NULL link captures remain valid';

 -- Deliberately malformed NEW derived fixture, never an edit to saved history:
 -- a fingerprint that omits the actual non-NULL link must not be accepted.
 candidate:=floor_private.wage_allocation_candidate_v1(club,period_start,period_end);
 SELECT jsonb_set(candidate,'{sources}',jsonb_agg(
  CASE WHEN x.value#>>'{source,id}'=cash_id::text THEN
   jsonb_set(x.value,'{source,financial_hash}',to_jsonb(md5((to_jsonb(p)-'cashier_shift_id')::text)))
  ELSE x.value END ORDER BY x.ordinality)) INTO forged_encoding
 FROM jsonb_array_elements(candidate->'sources') WITH ORDINALITY x(value,ordinality)
 CROSS JOIN public.dealer_pt_wage_payments p WHERE p.id=cash_id;
 INSERT INTO floor_private.wage_allocation_snapshots_v1(club_id,period_from,period_to,
  revision,actor_id,request_id,request_hash,source_revision,snapshot)
 VALUES(club,period_start,period_end,4,auth.uid(),gen_random_uuid(),'negative-fixture',
  md5(forged_encoding::text),forged_encoding);
 observed:=public.finance_get_wage_allocation_v1(club,period_start,period_end,4);
 ASSERT observed->>'source_current'='false','A non-NULL cashier link must never be omitted';
END $test$;
-- Actual PostgreSQL role boundary with synthetic claims; genuine Auth/UI is separate.
SET LOCAL ROLE authenticated;
DO $actors$
DECLARE result jsonb; actor uuid;
BEGIN
 FOREACH actor IN ARRAY ARRAY['bff1734b-b84f-47de-9eb4-ba88e19903cd'::uuid,
  '37510000-0000-4000-8000-000000000004'::uuid] LOOP
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  result:=public.finance_get_wage_allocation_v1('20050000-0000-4000-8000-000000000011',
   '2026-12-01T00:00:00+07:00','2026-12-31T23:59:59.999999+07:00',1);
  ASSERT result->>'revision'='1' AND result#>>'{totals,source_cost_vnd}'='500000';
 END LOOP;
 FOREACH actor IN ARRAY ARRAY['37510000-0000-4000-8000-000000000005'::uuid,
  '57080000-0000-4000-8000-000000000099'::uuid] LOOP
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  BEGIN
   PERFORM public.finance_get_wage_allocation_v1('20050000-0000-4000-8000-000000000011',
    '2026-12-01T00:00:00+07:00','2026-12-31T23:59:59.999999+07:00',1);
   RAISE EXCEPTION 'Unauthorized allocation read accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
 END LOOP;
END $actors$;
ROLLBACK;
