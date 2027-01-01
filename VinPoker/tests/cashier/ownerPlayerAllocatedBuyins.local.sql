-- Run on an isolated TEST copy containing legacy registrations, a split V04
-- buy-in, a deposit with surplus and both awarded and full-price commits.
BEGIN READ ONLY;
SET LOCAL plpgsql.check_asserts=on;
DO $test$
DECLARE
 c record; f jsonb; totals record; split_seen boolean:=false; surplus_seen boolean:=false;
 waived_seen boolean:=false; full_seen boolean:=false; legacy_seen boolean:=false;
BEGIN
 ASSERT current_database() LIKE 'vinpoker_test_%', 'isolated fixture required';
 ASSERT NOT has_function_privilege('authenticated','private.club_customer_financial_facts_v1(uuid)','EXECUTE');
 ASSERT NOT has_function_privilege('anon','private.club_customer_financial_facts_v1(uuid)','EXECUTE');
 FOR c IN
  SELECT r.id,r.club_id,r.player_id,r.total_pay,r.price_snapshot,k.intent_id,k.free_rake_awarded
  FROM public.tournament_registrations r
  LEFT JOIN private.v04_commits_v1 k ON k.registration_id=r.id
 LOOP
  SELECT x INTO STRICT f FROM jsonb_array_elements(private.club_customer_financial_facts_v1(c.club_id)) x
   WHERE x->>'id'=c.id::text AND x->>'kind' IN ('buyin','reentry');
  ASSERT f->>'playerId' IS NOT DISTINCT FROM c.player_id::text;
  IF c.intent_id IS NULL THEN
   legacy_seen:=true;
   ASSERT (f->>'grossPaid')::numeric=(SELECT coalesce(sum(applied_amount),0)
    FROM public.cashier_buyin_movements WHERE registration_id=c.id AND purpose='buyin' AND direction='in');
   CONTINUE;
  END IF;
  SELECT count(*) n,sum(a.amount) applied,sum(m.amount) received INTO totals
   FROM private.v04_allocations_v1 a JOIN public.cashier_buyin_movements m ON m.id=a.movement_id
   WHERE a.intent_id=c.intent_id;
  ASSERT totals.applied=c.total_pay AND (f->>'grossPaid')::numeric=totals.applied;
  ASSERT (f->>'verified')::boolean AND (f->>'cost')::numeric=totals.applied-(f->>'refunded')::numeric;
  ASSERT (f->>'rake')::numeric=CASE WHEN (f->>'cost')::numeric=0 THEN 0 ELSE (c.price_snapshot->>'rake')::numeric END;
  ASSERT NOT EXISTS (
   SELECT a.movement_id,a.amount FROM private.v04_allocations_v1 a WHERE a.intent_id=c.intent_id
   EXCEPT ALL
   SELECT (x->>'id')::uuid,(x->>'amount')::bigint FROM jsonb_array_elements(f->'movements') x WHERE x->>'kind'='buyin'
  );
  ASSERT totals.n=(SELECT count(*) FROM jsonb_array_elements(f->'movements') x WHERE x->>'kind'='buyin');
  split_seen:=split_seen OR totals.n>1;
  surplus_seen:=surplus_seen OR totals.received>totals.applied;
  waived_seen:=waived_seen OR c.free_rake_awarded;
  full_seen:=full_seen OR NOT c.free_rake_awarded;
 END LOOP;
 ASSERT split_seen AND surplus_seen AND waived_seen AND full_seen AND legacy_seen, 'incomplete TEST fixture';
END $test$;
-- Actor scope is checked at the public RPC, including when the customer
-- has the same display name as an unrelated member of the club.
DO $scope$
DECLARE
 sample record; result jsonb; customer uuid;
BEGIN
 SELECT r.player_id,r.club_id,r.id,r.total_pay,c.owner_id
 INTO STRICT sample
 FROM private.v04_commits_v1 k
 JOIN public.tournament_registrations r ON r.id=k.registration_id
 JOIN public.clubs c ON c.id=r.club_id
 WHERE c.owner_id IS NOT NULL AND r.player_id<>c.owner_id
  AND NOT EXISTS (SELECT 1 FROM public.club_members m WHERE m.club_id=r.club_id AND m.player_user_id=r.player_id)
  AND EXISTS (SELECT 1 FROM public.club_members m JOIN public.profiles p ON p.display_name=m.full_name
              WHERE m.club_id=r.club_id AND p.user_id=r.player_id)
 ORDER BY r.id LIMIT 1;
 customer:=sample.player_id;
 PERFORM set_config('request.jwt.claim.sub',sample.owner_id::text,true);
 result:=public.get_owner_player_financial_report_v1(sample.club_id,customer);
 ASSERT result->'selected'->>'customerRef'=customer::text;
 ASSERT EXISTS (SELECT 1 FROM jsonb_array_elements(result->'history') h
  WHERE h->>'id'=sample.id::text AND (h->>'grossPaid')::numeric=sample.total_pay);
 PERFORM set_config('request.jwt.claim.sub',customer::text,true);
 BEGIN
  PERFORM public.get_owner_player_financial_report_v1(sample.club_id,customer);
  RAISE EXCEPTION 'player_read_owner_report';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $scope$;

ROLLBACK;
