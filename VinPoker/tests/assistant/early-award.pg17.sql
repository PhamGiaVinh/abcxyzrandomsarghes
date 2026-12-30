-- Only under the savepoint after the native runner-up bust. No external payment.
DO $$
DECLARE x record; review jsonb; ranks jsonb; offer jsonb; award jsonb;
 rank_req uuid:=gen_random_uuid(); award_req uuid:=gen_random_uuid();
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
 THEN RAISE EXCEPTION 'isolated archive required'; END IF;
 SELECT t.event_id ev,c.id club,c.owner_id actor,e.id entry,e.player_id player,s.participation_id part
 INTO STRICT x FROM public.tournaments t JOIN public.clubs c ON c.id=t.club_id
 JOIN public.tournament_entries e ON e.tournament_id=t.id AND e.status='busted'
 JOIN public.multi_day_final_seatings_v1 s ON s.final_tournament_id=t.id AND s.entry_id=e.id AND s.player_id=e.player_id
 WHERE t.phase='final';
 UPDATE public.club_settings SET timezone='Asia/Ho_Chi_Minh' WHERE club_id=x.club;
 INSERT INTO public.assistant_daily_optins(club_id,owner_id,digest_v2_enabled) VALUES(x.club,x.actor,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',x.actor)::text,true);
 SET LOCAL ROLE authenticated;
 review:=public.get_multi_day_individual_rank_review_v1(x.ev);
 ranks:=public.confirm_multi_day_individual_ranks_v1(x.ev,review->>'sourceHash',ARRAY[x.entry],rank_req);
 IF ranks->>'outcome' IS DISTINCT FROM 'recorded'
   OR public.confirm_multi_day_individual_ranks_v1(x.ev,review->>'sourceHash',ARRAY[x.entry],rank_req) IS DISTINCT FROM ranks
 THEN RAISE EXCEPTION 'runner-up rank replay'; END IF;
 offer:=public.get_multi_day_individual_obligation_preview_v1(x.ev,x.part);
 IF offer->>'state' IS DISTINCT FROM 'READY_TO_CONFIRM' OR offer#>>'{quote,rank}' IS DISTINCT FROM '2'
   OR (offer#>>'{quote,totalVnd}')::numeric IS DISTINCT FROM 70000
 THEN RAISE EXCEPTION 'unexpected individual award %',offer->>'state'; END IF;
 award:=public.confirm_multi_day_individual_obligation_v1(x.ev,x.part,offer#>>'{quote,quoteHash}',
   offer#>>'{funding,sourceInputHash}',offer#>>'{budget,budgetHash}',award_req);
 IF award->>'outcome' IS DISTINCT FROM 'recorded' OR award->>'paymentExecution' IS DISTINCT FROM 'NOT_PERFORMED'
   OR public.confirm_multi_day_individual_obligation_v1(x.ev,x.part,offer#>>'{quote,quoteHash}',
     offer#>>'{funding,sourceInputHash}',offer#>>'{budget,budgetHash}',award_req) IS DISTINCT FROM award
 THEN RAISE EXCEPTION 'individual obligation replay'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',x.player)::text,true);
 BEGIN
   PERFORM public.confirm_multi_day_individual_obligation_v1(x.ev,x.part,offer#>>'{quote,quoteHash}',
     offer#>>'{funding,sourceInputHash}',offer#>>'{budget,budgetHash}',award_req);
   RAISE EXCEPTION 'player received owner award receipt';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 IF EXISTS(SELECT FROM public.tournament_prize_payments) THEN RAISE EXCEPTION 'premature payment'; END IF;
END $$;

\if :{?early_race}
SELECT 'PASS unpaid early award ready for concurrent requests';
\else
CREATE TEMP TABLE early_intent(request_id uuid, confirmation text, result jsonb) ON COMMIT DROP;
CREATE FUNCTION pg_temp.early_balance(rev integer,expected bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE o private.multi_day_individual_obligations_v1; club uuid; d date:=current_date-2; source jsonb;
 ledger jsonb; digest jsonb; paid uuid; payment jsonb; target jsonb; req uuid:=gen_random_uuid();
 original early_intent;
BEGIN
 SELECT * INTO STRICT o FROM private.multi_day_individual_obligations_v1;
 SELECT club_id INTO STRICT club FROM public.tournaments WHERE id=o.tournament_id;
 IF rev=3 THEN SELECT * INTO STRICT original FROM early_intent; END IF;
 IF rev>1 THEN
   SELECT id INTO STRICT paid FROM public.tournament_prize_payments
     WHERE tournament_id=o.tournament_id AND multi_day_participation_id=o.participation_id
       AND status='paid' AND prize_amount=70000 AND finished_place=2;
 END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',o.actor_id)::text,true);
 SET LOCAL ROLE authenticated;
 IF rev=1 THEN PERFORM public.assistant_owner_support(club,d);
 ELSE PERFORM public.assistant_correct_support_day(club,d,rev-1,gen_random_uuid(),'source_fix'); END IF;
 source:=public.assistant_owner_payout_sources(club,d,rev);
 digest:=public.assistant_owner_digest_v2(club,d,rev);
 ledger:=public.get_tournament_payout_recipients(o.tournament_id);
 IF source->>'total' IS DISTINCT FROM expected::text OR source->'artifact' IS DISTINCT FROM digest->'artifact_id'
   OR digest#>>'{content_payload,metrics,payout_outstanding_vnd,value}' IS DISTINCT FROM expected::text
   OR jsonb_array_length(source->'rows') IS DISTINCT FROM 1 OR source#>>'{rows,0,due}' IS DISTINCT FROM expected::text
   OR source#>>'{rows,0,event}' IS DISTINCT FROM o.event_id::text OR source#>>'{rows,0,tour}' IS DISTINCT FROM o.tournament_id::text
   OR source::text LIKE '%'||o.player_id::text||'%'
   OR (ledger->>'owedTotal')::bigint-(ledger->>'paidTotal')::bigint IS DISTINCT FROM expected
   OR (ledger->>'paidCount')::int IS DISTINCT FROM least(rev-1,1)
 THEN RAISE EXCEPTION 'early award balance mismatch at %, due %, cashier owed %, paid %',rev,source->>'total',ledger->>'owedTotal',ledger->>'paidTotal'; END IF;
 IF rev<3 THEN
   IF source#>>'{rows,0,basis}' IS DISTINCT FROM 'individual' OR source#>>'{rows,0,awards,0,receipt}' IS DISTINCT FROM o.request_id::text
     OR source#>>'{rows,0,awards,0,payment}' IS DISTINCT FROM paid::text OR ledger->>'liabilityScope' IS DISTINCT FROM 'INDIVIDUAL'
   THEN RAISE EXCEPTION 'individual receipt mismatch'; END IF;
 ELSE
   IF source#>>'{rows,0,basis}' IS DISTINCT FROM 'global'
     OR public.assistant_owner_payout_sources(club,d,1)#>>'{rows,0,awards,0,payment}' IS NOT NULL
     OR public.assistant_owner_payout_sources(club,d,1)->>'total' IS DISTINCT FROM '70000'
     OR public.assistant_owner_payout_sources(club,d,2)#>>'{rows,0,awards,0,payment}' IS DISTINCT FROM paid::text
     OR public.assistant_owner_payout_sources(club,d,2)->>'total' IS DISTINCT FROM '0'
   THEN RAISE EXCEPTION 'global replaced historical receipt'; END IF;
   IF public.record_multi_day_prize_payment_v1(o.event_id,o.participation_id,'cash',original.confirmation,original.request_id)
          IS DISTINCT FROM original.result
     OR public.record_multi_day_prize_payment_v1(o.event_id,o.participation_id,'cash',original.confirmation,gen_random_uuid())->>'error'
          IS DISTINCT FROM 'payout_confirmation_stale'
   THEN RAISE EXCEPTION 'pre-close intent changed or accepted twice after global close'; END IF;
 END IF;
 IF rev=1 THEN
   target:=ledger#>'{places,0}';
   PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',o.player_id)::text,true);
   IF public.record_multi_day_prize_payment_v1(o.event_id,o.participation_id,'cash',target->>'confirmationToken',req)->>'error'
        IS DISTINCT FROM 'actor_not_allowed' THEN RAISE EXCEPTION 'player marked own prize'; END IF;
   PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',o.actor_id)::text,true);
   payment:=public.record_multi_day_prize_payment_v1(o.event_id,o.participation_id,'cash',target->>'confirmationToken',req);
   IF payment->>'outcome' IS DISTINCT FROM 'recorded' OR payment->>'prize_amount' IS DISTINCT FROM '70000'
     OR public.record_multi_day_prize_payment_v1(o.event_id,o.participation_id,'cash',target->>'confirmationToken',req) IS DISTINCT FROM payment
     OR public.record_multi_day_prize_payment_v1(o.event_id,o.participation_id,'bank',target->>'confirmationToken',req)->>'error' IS DISTINCT FROM 'request_payload_conflict'
   THEN RAISE EXCEPTION 'early payment replay %',payment->>'error'; END IF;
 END IF;
 RESET ROLE;
 IF rev=1 THEN INSERT INTO early_intent VALUES(req,target->>'confirmationToken',payment); END IF;
 IF (SELECT count(*) FROM public.tournament_prize_payments)<>1 THEN RAISE EXCEPTION 'duplicate early payment'; END IF;
END $$;
SELECT pg_temp.early_balance(1,70000);
SELECT pg_temp.early_balance(2,0);
SELECT pg_temp.close_final();
SELECT pg_temp.early_balance(3,130000);
SELECT 'PASS native early rank, individual award, simulated cash, GLOBAL transition, frozen V2 balances 70000/0/130000';
\endif
