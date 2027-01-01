-- Synthetic historical records. No payment execution or native finalization intent.
CREATE FUNCTION pg_temp.seed_individual_prize(flight_id uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
 a uuid:='92000000-0000-4000-8000-000000000001';
 actor uuid:='91000000-0000-4000-8000-000000000001';
 ev uuid:=gen_random_uuid(); tour uuid:=gen_random_uuid(); part uuid:=gen_random_uuid();
 entry uuid:=gen_random_uuid(); seat uuid:=gen_random_uuid(); draw uuid:=gen_random_uuid();
 player uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); h text:=repeat('a',32);
 multi boolean:=coalesce(current_setting('vinpoker.test_prize',true)='multi',false);
 stamp timestamptz:=now()-interval '9 days'; evidence jsonb;
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
 THEN RAISE EXCEPTION 'isolated archive required'; END IF;
 IF multi THEN
   SELECT event_id INTO STRICT ev FROM public.tournaments WHERE id=flight_id AND club_id=a AND phase='flight';
   SELECT ((((r.queued_at AT TIME ZONE s.timezone)::date+1)+time '06:00') AT TIME ZONE s.timezone) - interval '1 hour'
     INTO STRICT stamp FROM public.assistant_replies r JOIN public.club_settings s ON s.club_id=r.club_id
     WHERE r.club_id=a AND r.event_key='422:1';
 END IF;
 INSERT INTO auth.users(id) VALUES(player);
 IF NOT multi THEN INSERT INTO public.tournament_events(id,club_id,name) VALUES(ev,a,'TEST individual'); END IF;
 INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,live_status,event_id,phase)
 VALUES(tour,a,'TEST individual final',CASE WHEN multi THEN stamp-interval '30 minutes' ELSE stamp END,
   CASE WHEN multi THEN 100000 ELSE 150000 END,'playing',ev,'final');
 UPDATE public.tournament_events SET final_tournament_id=tour WHERE id=ev;
 -- Historical inactive seat and entry, followed by the immutable qualification records.
 INSERT INTO public.tournament_entries(id,tournament_id,player_id,entry_no,status) VALUES(entry,tour,player,1,'busted');
 INSERT INTO public.tournament_seats(id,tournament_id,player_id,entry_id,seat_number,is_active,status)
 VALUES(seat,tour,player,entry,1,false,'busted');
 INSERT INTO public.seat_draw_receipts(id,tournament_id,player_id,entry_id,seat_id,display_name,seat_number,receipt_code,draw_type)
 VALUES(draw,tour,player,entry,seat,'TEST private',1,'TESTIND','initial');
 INSERT INTO public.multi_day_qualification_rules_v1(event_id,club_id,final_tournament_id,policy,itm_percent,
   day2_percent,min_cash_x,buy_in_vnd,rake_vnd,configured_by)
 VALUES(ev,a,tour,'SUM_STACKS',10,20,1,CASE WHEN multi THEN 100000 ELSE 150000 END,0,actor);
 INSERT INTO public.multi_day_qualification_locks_v1(event_id,request_id,actor_id,source_hash,selection_hash,
   flight_ids,participation_count,receipt) VALUES(ev,gen_random_uuid(),actor,h,h,CASE WHEN multi THEN ARRAY(
     SELECT t.id FROM public.tournaments t WHERE t.club_id=a AND t.phase='flight' AND t.event_id=ev ORDER BY t.id
   ) ELSE '{}'::uuid[] END,1,'{}');
 INSERT INTO public.multi_day_final_participations_v1(id,event_id,final_tournament_id,player_id,policy,
   carried_stack,participation_floor_vnd,source_bags) VALUES(part,ev,tour,player,'SUM_STACKS',100000,150000,'[]');
 INSERT INTO public.multi_day_final_seatings_v1(participation_id,final_tournament_id,player_id,entry_id,
   seat_id,receipt_id,seed_stack,seed_revision,source_hash,source_bags,seated_by)
 VALUES(part,tour,player,entry,seat,draw,100000,1,h,'[]',actor);
 INSERT INTO private.multi_day_individual_results_v1(event_id,participation_id,tournament_id,entry_id,
   player_id,entry_no,finished_place,source_hash,source_snapshot,actor_id,request_id,confirmed_at)
 VALUES(ev,part,tour,entry,player,1,2,h,'{}',actor,gen_random_uuid(),stamp);
 INSERT INTO private.multi_day_individual_obligations_v1(participation_id,event_id,tournament_id,entry_id,
   player_id,finished_place,amount_vnd,quote_hash,source_input_hash,budget_hash,
   quote_snapshot,funding_snapshot,budget_snapshot,actor_id,request_id,confirmed_at)
 VALUES(part,ev,tour,entry,player,2,250000,h,h,h,'{}','{}','{}',actor,req,stamp);
 evidence:=public.assistant_digest_payout_sources(a);
 IF evidence->>'total' IS DISTINCT FROM (CASE WHEN multi THEN '2900000' ELSE '650000' END) OR evidence::text LIKE '%'||player::text||'%'
   OR (evidence->'rows' @> jsonb_build_array(jsonb_build_object('basis','individual','tour',tour,'event',ev,
     'due',250000,'awards',jsonb_build_array(jsonb_build_object('receipt',req,'amount',250000,'payment',NULL))))) IS NOT TRUE
 THEN RAISE EXCEPTION 'individual payout missing or identity exposed'; END IF;
 IF multi THEN RETURN; END IF; -- Separate revision in multi-prize.pg17.sql.
 -- Reconcile the same participation against a synthetic global close. Keep the original for the browser.
 BEGIN
   INSERT INTO public.multi_day_payout_finalizations_v1(event_id,club_id,final_tournament_id,
     request_id,actor_id,request_hash,rules_version,funding_revision,qualification_revision,payout_input_hash,
     direct_pool_vnd,transfer_pool_vnd,fee_vnd,recorded_overlay_vnd,unpaid_obligation_vnd,
     club_retained_tie_vnd,unallocated_pool_vnd,obligations,tie_batches,source_snapshot,receipt,finalized_at)
   VALUES(ev,a,tour,gen_random_uuid(),actor,h,h,h,h,h,750000,0,0,0,750000,0,0,jsonb_build_array(
     jsonb_build_object('playerId',player,'participationId',part,'rank',2,'totalVnd',250000,'paidVnd',0),
     jsonb_build_object('playerId',gen_random_uuid(),'participationId',gen_random_uuid(),'rank',1,'totalVnd',500000,'paidVnd',0)),
     '[]','{}','{}',stamp+interval '1 day');
   IF public.assistant_digest_payout_due(a) IS DISTINCT FROM 1150000
     OR public.assistant_digest_payout_sources(a)::text LIKE '%individual%'
   THEN RAISE EXCEPTION 'individual award double counted after global close'; END IF;
   RAISE SQLSTATE 'Z0001';
 EXCEPTION WHEN SQLSTATE 'Z0001' THEN NULL;
 END;
 IF public.assistant_digest_payout_sources(a) IS DISTINCT FROM evidence THEN RAISE EXCEPTION 'individual replay'; END IF;
END $$;
DO $$ BEGIN
 IF current_setting('vinpoker.test_prize',true) IS DISTINCT FROM 'multi' THEN PERFORM pg_temp.seed_individual_prize(NULL); END IF;
END $$;
