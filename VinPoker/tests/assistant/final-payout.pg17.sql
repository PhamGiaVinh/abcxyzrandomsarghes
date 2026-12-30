-- Invoked only in final-day.pg17.sql's disposable local database.
DO $$
DECLARE x record; r jsonb;
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
 THEN RAISE EXCEPTION 'isolated archive required'; END IF;
 SELECT t.id tour,t.event_id ev,c.owner_id actor,e.player_id player,e.id entry,s.chip_count chips,
   s.tournament_table_id tab,z.revision,z.control_epoch epoch,z.id sid INTO STRICT x
 FROM public.tournaments t JOIN public.clubs c ON c.id=t.club_id
 JOIN public.tournament_entries e ON e.tournament_id=t.id
 JOIN public.tournament_seats s ON s.entry_id=e.id AND s.is_active
 JOIN public.table_sessions z ON z.id=s.table_session_id AND z.tournament_id=t.id
 WHERE t.phase='final' AND e.status='seated' AND s.seat_number=6;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',x.actor)::text,true);
 SET LOCAL ROLE authenticated;
 r:=public.floor_bust_player_v3(x.entry,x.revision,x.epoch,x.chips,gen_random_uuid(),'TEST runner up');
 IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'bust %',r->>'error'; END IF;
 RESET ROLE;
END $$;
CREATE FUNCTION pg_temp.close_final() RETURNS void LANGUAGE plpgsql AS $$
DECLARE x record; r jsonb; preview jsonb; receipt jsonb; req uuid:=gen_random_uuid();
BEGIN
 SELECT t.id tour,t.event_id ev,c.owner_id actor,e.player_id player,e.id entry,s.chip_count chips,
   s.tournament_table_id tab,z.revision,z.control_epoch epoch,z.id sid INTO STRICT x
 FROM public.tournaments t JOIN public.clubs c ON c.id=t.club_id
 JOIN public.tournament_entries e ON e.tournament_id=t.id
 JOIN public.tournament_seats s ON s.entry_id=e.id AND s.is_active
 JOIN public.table_sessions z ON z.id=s.table_session_id AND z.tournament_id=t.id
 WHERE t.phase='final' AND e.status='seated';
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',x.actor)::text,true);
 SET LOCAL ROLE authenticated;
 r:=public.floor_free_sit_player_v1(x.entry,x.revision,x.epoch,x.chips,gen_random_uuid(),'TEST final winner');
 IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'free winner %',r->>'error'; END IF;
 RESET ROLE;
 SELECT revision INTO STRICT x.revision FROM public.table_sessions WHERE id=x.sid;
 SET LOCAL ROLE authenticated;
 r:=public.close_tournament_table_v4(x.tab,x.revision,gen_random_uuid());
 IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'table close %',r->>'error'; END IF;
 r:=public.close_tournament(x.tour,'TEST final result');
 IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'tour close %',r->>'error'; END IF;
 RESET ROLE;
 IF (SELECT finished_place FROM public.tournament_entries WHERE id=x.entry) IS DISTINCT FROM 1
 OR NOT EXISTS(SELECT FROM public.tournament_entries WHERE tournament_id=x.tour AND status='busted' AND finished_place=2)
 THEN RAISE EXCEPTION 'winner rank'; END IF;
 SET LOCAL ROLE authenticated;
 preview:=public.multi_day_payout_preview_v1(x.ev);
 IF (preview @> '{"state":"READY","directPoolVnd":200000,"requiredShortfallVnd":0,"unallocatedPoolVnd":0,
   "obligations":[{"rank":1,"totalVnd":130000},{"rank":2,"totalVnd":70000}]}') IS NOT TRUE
 OR jsonb_array_length(preview->'obligations') IS DISTINCT FROM 2
 THEN RAISE EXCEPTION 'unexpected payout preview %',preview->>'state'; END IF;
 FOR i IN 1..2 LOOP
   receipt:=public.multi_day_finalize_payout_v1(x.ev,preview->>'rulesVersion',preview->>'fundingRevision',
     preview->>'qualificationRevision',preview->>'payoutInputHash',req);
   IF receipt->>'state' IS DISTINCT FROM 'FINALIZED_OBLIGATIONS'
     OR receipt->>'paymentExecution' IS DISTINCT FROM 'NOT_PERFORMED'
     OR (i=2 AND receipt->>'idempotent' IS DISTINCT FROM 'true')
   THEN RAISE EXCEPTION 'finalization replay %',i; END IF;
 END LOOP;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',x.player)::text,true);
 BEGIN
   PERFORM public.multi_day_finalize_payout_v1(x.ev,preview->>'rulesVersion',preview->>'fundingRevision',
     preview->>'qualificationRevision',preview->>'payoutInputHash',req);
   RAISE EXCEPTION 'player read owner receipt';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
END $$;
SAVEPOINT before_early_award;
\i tests/assistant/early-award.pg17.sql
\if :{?early_race}
RELEASE SAVEPOINT before_early_award;
\else
ROLLBACK TO before_early_award;
SELECT pg_temp.close_final();
DO $$
DECLARE f public.multi_day_payout_finalizations_v1; evidence jsonb;
BEGIN
 SELECT * INTO STRICT f FROM public.multi_day_payout_finalizations_v1;
 evidence:=public.assistant_digest_payout_sources(f.club_id);
 IF f.unpaid_obligation_vnd<>200000 OR f.paid_player_vnd<>0
   OR EXISTS(SELECT FROM public.tournament_prize_payments)
   OR evidence->>'total' IS DISTINCT FROM '200000' OR jsonb_array_length(evidence->'rows') IS DISTINCT FROM 1
   OR (evidence->'rows' @> jsonb_build_array(jsonb_build_object('basis','global','receipt',f.request_id,
     'tour',f.final_tournament_id,'event',f.event_id,'due',200000,'overlay',0))) IS NOT TRUE
   OR evidence IS DISTINCT FROM public.assistant_digest_payout_sources(f.club_id)
 THEN RAISE EXCEPTION 'owner payout source mismatch'; END IF;
END $$;
SELECT 'PASS native final payout, confirmed rank, replay, player denial, one global receipt and no payment';

-- Simulate the cashier's cash markers only inside this disposable transaction.
-- Separate statements let each frozen report observe the prior marker.
CREATE FUNCTION pg_temp.check_final_balance(rev integer, expected bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE f public.multi_day_payout_finalizations_v1; d date:=current_date-2;
 owner_report jsonb; source jsonb; places jsonb; target jsonb; payment jsonb;
 req uuid:=gen_random_uuid(); part uuid; confirmation text; rank_no integer:=3-rev;
BEGIN
 SELECT * INTO STRICT f FROM public.multi_day_payout_finalizations_v1;
 IF rev=1 THEN
   UPDATE public.club_settings SET timezone='Asia/Ho_Chi_Minh' WHERE club_id=f.club_id;
   INSERT INTO public.assistant_daily_optins(club_id,owner_id,digest_v2_enabled) VALUES(f.club_id,f.actor_id,true);
 END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',f.actor_id)::text,true);
 SET LOCAL ROLE authenticated;
 IF rev=1 THEN
   PERFORM public.assistant_owner_support(f.club_id,d);
 ELSE
   PERFORM public.assistant_correct_support_day(f.club_id,d,rev-1,gen_random_uuid(),'source_fix');
 END IF;
 owner_report:=public.assistant_owner_digest_v2(f.club_id,d,rev);
 source:=public.assistant_owner_payout_sources(f.club_id,d,rev);
 places:=public.get_tournament_payout_recipients(f.final_tournament_id);
 IF owner_report#>>'{content_payload,metrics,payout_outstanding_vnd,value}' IS DISTINCT FROM expected::text
   OR source->>'total' IS DISTINCT FROM expected::text OR source->'artifact' IS DISTINCT FROM owner_report->'artifact_id'
   OR source#>>'{rows,0,receipt}' IS DISTINCT FROM f.request_id::text
   OR source#>>'{rows,0,due}' IS DISTINCT FROM expected::text
   OR places->>'owedTotal' IS DISTINCT FROM '200000' OR places->>'paidTotal' IS DISTINCT FROM (200000-expected)::text
   OR places->>'paidCount' IS DISTINCT FROM (rev-1)::text
   OR public.assistant_owner_payout_sources(f.club_id,d,1)->>'total' IS DISTINCT FROM '200000'
   OR (rev=3 AND public.assistant_owner_payout_sources(f.club_id,d,2)->>'total' IS DISTINCT FROM '130000')
 THEN RAISE EXCEPTION 'owner and cashier disagree at revision %, due %, paid %',rev,source->>'total',places->>'paidTotal'; END IF;
 IF rev<3 THEN
   SELECT value INTO STRICT target FROM jsonb_array_elements(places->'places') WHERE value->>'finishedPlace'=rank_no::text;
   part:=(target->>'multiDayParticipationId')::uuid;
   confirmation:=target->>'confirmationToken';
   payment:=public.record_multi_day_prize_payment_v1(f.event_id,part,'cash',confirmation,req);
   IF payment->>'outcome' IS DISTINCT FROM 'recorded'
     OR payment->>'prize_amount' IS DISTINCT FROM (CASE WHEN rev=1 THEN '70000' ELSE '130000' END)
     OR public.record_multi_day_prize_payment_v1(f.event_id,part,'cash',confirmation,req) IS DISTINCT FROM payment
     OR public.record_multi_day_prize_payment_v1(f.event_id,part,'bank',confirmation,req)->>'error' IS DISTINCT FROM 'request_payload_conflict'
     OR public.record_multi_day_prize_payment_v1(f.event_id,part,'cash',confirmation,gen_random_uuid())->>'ok' IS DISTINCT FROM 'false'
   THEN RAISE EXCEPTION 'cash marker or replay %, %',rev,payment->>'error'; END IF;
 END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM public.tournament_prize_payments WHERE tournament_id=f.final_tournament_id)<>least(rev,2)
 THEN RAISE EXCEPTION 'duplicate payment'; END IF;
END $$;
SAVEPOINT sequential_markers;
SELECT pg_temp.check_final_balance(1,200000);
SELECT pg_temp.check_final_balance(2,130000);
SELECT pg_temp.check_final_balance(3,0);
SELECT 'PASS two simulated cash records, duplicate and changed requests, native balances 200000/130000/0 and frozen Owner V2 sources';
ROLLBACK TO sequential_markers;
\endif
