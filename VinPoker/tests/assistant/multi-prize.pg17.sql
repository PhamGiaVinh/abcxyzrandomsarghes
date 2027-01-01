-- Historical TEST receipts only. Capture the global close in a new revision.
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 actor uuid:='91000000-0000-4000-8000-000000000001';
 o private.multi_day_individual_obligations_v1; d date; req uuid:=gen_random_uuid();
 close_id uuid:=gen_random_uuid(); h text:=repeat('b',32); before_row jsonb; corrected jsonb; after_row jsonb;
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
 THEN RAISE EXCEPTION 'isolated archive required'; END IF;
 SELECT x.* INTO STRICT o FROM private.multi_day_individual_obligations_v1 x
 JOIN public.tournaments flight ON flight.event_id=x.event_id AND flight.phase='flight'
 JOIN public.tournament_registrations r ON r.tournament_id=flight.id AND r.club_id=flight.club_id
 WHERE r.club_id=a AND r.reference_code='TESTFEE2';
 SELECT business_day,payout_sources INTO STRICT d,before_row FROM public.assistant_owner_support_days
 WHERE club_id=a AND revision=1 AND report->'supportAccepted'='["422:1"]'::jsonb;
 IF EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) role_name
   WHERE has_function_privilege(role_name,'public.assistant_snapshot_flight_payout()','EXECUTE'))
 THEN RAISE EXCEPTION 'unexpected trigger grants'; END IF;
 IF before_row->>'total' IS DISTINCT FROM '2900000' OR (before_row->'rows' @>
   jsonb_build_array(jsonb_build_object('basis','individual','tour',o.tournament_id,'event',o.event_id,
     'due',250000,'awards',jsonb_build_array(jsonb_build_object('receipt',o.request_id,'payment',NULL))))) IS NOT TRUE
 THEN RAISE EXCEPTION 'missing individual obligation'; END IF;
 INSERT INTO public.multi_day_payout_finalizations_v1(event_id,club_id,final_tournament_id,
   request_id,actor_id,request_hash,rules_version,funding_revision,qualification_revision,payout_input_hash,
   direct_pool_vnd,transfer_pool_vnd,fee_vnd,recorded_overlay_vnd,unpaid_obligation_vnd,
   club_retained_tie_vnd,unallocated_pool_vnd,obligations,tie_batches,source_snapshot,receipt,finalized_at)
 VALUES(o.event_id,a,o.tournament_id,close_id,actor,h,h,h,h,h,400000,300000,68000,50000,750000,0,0,jsonb_build_array(
   jsonb_build_object('playerId',o.player_id,'participationId',o.participation_id,'rank',2,'totalVnd',250000,'paidVnd',0),
   jsonb_build_object('playerId',gen_random_uuid(),'participationId',gen_random_uuid(),'rank',1,'totalVnd',500000,'paidVnd',0)),
   '[]','{}','{}',statement_timestamp());
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 corrected:=public.assistant_correct_support_day(a,d,1,req,'reconciliation');
 after_row:=public.assistant_owner_payout_sources(a,d,2);
 IF after_row->>'total' IS DISTINCT FROM '3400000' OR jsonb_array_length(after_row->'rows') IS DISTINCT FROM 5
   OR (after_row->'rows' @> jsonb_build_array(jsonb_build_object('basis','global','event',o.event_id,
     'tour',o.tournament_id,'due',750000,'overlay',50000,'receipt',close_id))) IS NOT TRUE
   OR after_row::text LIKE '%'||o.request_id::text||'%'
   OR public.assistant_correct_support_day(a,d,1,req,'reconciliation') IS DISTINCT FROM corrected
   OR public.assistant_owner_payout_sources(a,d,1) IS DISTINCT FROM before_row
   OR public.assistant_owner_payout_sources(a,d,3) IS NOT NULL
 THEN RAISE EXCEPTION 'multi-day revision or replay mismatch'; END IF;
END $$;
COMMIT;
SELECT json_build_object('final',x.tournament_id,'event',x.event_id,'individual',x.request_id,'global',f.request_id)
 FROM private.multi_day_individual_obligations_v1 x
 JOIN public.multi_day_payout_finalizations_v1 f ON f.event_id=x.event_id AND f.final_tournament_id=x.tournament_id
 JOIN public.tournaments flight ON flight.event_id=x.event_id AND flight.phase='flight'
 JOIN public.tournament_registrations r ON r.tournament_id=flight.id AND r.club_id=flight.club_id
 WHERE r.club_id='92000000-0000-4000-8000-000000000001' AND r.reference_code='TESTFEE2';
