BEGIN;
DO $$ BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname='pg_net') THEN RAISE EXCEPTION 'isolated archive required'; END IF;
END $$;
DO $$
DECLARE x record; r jsonb; fin uuid; ev uuid; quote uuid; guarded boolean:=current_setting('fixture.guarded')::boolean;
 sent bigint:=floor(extract(epoch FROM statement_timestamp())); opts jsonb; bid uuid:=gen_random_uuid(); rq uuid;
BEGIN
 SELECT r.id,r.club_id,r.player_id,r.tournament_id,upper(r.reference_code) ref,e.table_id,c.owner_id,l.id binding,
   s.table_session_id sid,s.entry_number
 INTO STRICT x FROM public.tournament_registrations r
 JOIN public.tournament_entries e ON e.registration_id=r.id AND e.status='seated' AND e.seat_number=4
 JOIN public.tournament_seats s ON s.id=e.seat_id AND s.is_active
 JOIN public.clubs c ON c.id=r.club_id
 JOIN public.assistant_links l ON l.club_id=r.club_id AND l.actor=r.player_id AND l.bot=111 AND l.chat=81 AND l.revoked_at IS NULL;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',x.owner_id)::text,true);
 SET LOCAL ROLE authenticated;
 r:=public.create_tournament_with_levels_v1(x.club_id,jsonb_build_object('name','Day 2 TEST',
   'start_time',now()+interval '1 day','buy_in',100000,'rake_amount',0,'service_fee_amount',0,
   'starting_stack',20000,'game_type','nlh','minutes_per_level',20,'late_reg_close_level',6),
   '[{"level_number":1,"small_blind":100,"big_blind":200,"ante":0,"duration_minutes":20,"is_break":false}]',gen_random_uuid(),x.owner_id);
 fin:=(r->>'tournament_id')::uuid;
 RESET ROLE;
 INSERT INTO public.tournament_events(club_id,name,final_tournament_id,itm_percent,buy_in,rake_amount)
 VALUES(x.club_id,'Final TEST',fin,100,100000,0) RETURNING id INTO ev;
 INSERT INTO auth.users(id) VALUES(bid);
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES(x.club_id,bid,111,91,statement_timestamp()-interval '30 seconds');
 INSERT INTO public.tournament_entries(tournament_id,player_id,entry_no,source,status,busted_at)
 VALUES(fin,bid,1,'staff','busted',now());
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 quote:=(public.assistant_register_quote(x.club_id,111,81,fin,701,sent)->>'id')::uuid;
 rq:=(public.assistant_reentry_quote(x.club_id,111,91,fin,702,sent)->>'id')::uuid;
 IF quote IS NULL OR rq IS NULL THEN RAISE EXCEPTION 'ordinary quotes unavailable % %',quote IS NULL,rq IS NULL; END IF;
 RESET ROLE;
 UPDATE public.tournaments SET event_id=ev,phase='final' WHERE id=fin;
 UPDATE public.tournaments SET event_id=ev,phase='flight',flight_label='TEST A' WHERE id=x.tournament_id;
 INSERT INTO public.multi_day_package_release_v1(id,enabled,allowed_club_ids) VALUES(true,true,ARRAY[x.club_id])
 ON CONFLICT(id) DO UPDATE SET enabled=true,allowed_club_ids=excluded.allowed_club_ids;
 SET LOCAL ROLE service_role;
 r:=public.assistant_register_quote(x.club_id,111,91,x.tournament_id,705,sent);
 IF (r IS NULL) IS DISTINCT FROM guarded THEN RAISE EXCEPTION 'rules missing'; END IF;
 RESET ROLE;
 INSERT INTO public.multi_day_qualification_rules_v1(event_id,club_id,final_tournament_id,policy,itm_percent,day2_percent,
 min_cash_x,buy_in_vnd,rake_vnd,configured_by) VALUES(ev,x.club_id,fin,'SELECT_LARGEST',100,100,0,100000,0,x.owner_id);
 SET LOCAL ROLE service_role;
 r:=public.assistant_register_quote(x.club_id,111,81,fin,703,sent);
 IF (r IS NULL) IS DISTINCT FROM guarded THEN RAISE EXCEPTION 'final quote fence'; END IF;
 r:=public.assistant_reentry_quote(x.club_id,111,91,fin,704,sent);
 IF (r IS NULL) IS DISTINCT FROM guarded THEN RAISE EXCEPTION 'reentry quote fence'; END IF;
 opts:=public.assistant_register_options(x.club_id,111,81,sent);
 IF (opts @> jsonb_build_array(jsonb_build_object('id',fin))) IS DISTINCT FROM (NOT guarded)
 THEN RAISE EXCEPTION 'final list fence'; END IF;
 IF guarded THEN
   IF public.assistant_register_confirm(x.club_id,111,81,quote) IS NOT NULL
   OR public.assistant_reentry_confirm(x.club_id,111,91,rq) IS NOT NULL
   THEN RAISE EXCEPTION 'stale offer accepted'; END IF;
 END IF;
 RESET ROLE;
 SET LOCAL ROLE service_role;
 quote:=(public.assistant_register_quote(x.club_id,111,91,x.tournament_id,706,sent)->>'id')::uuid;
 IF quote IS NULL THEN RAISE EXCEPTION 'valid flight missing'; END IF;
 RESET ROLE;
 INSERT INTO public.multi_day_flight_ends_v1(flight_tournament_id,event_id,club_id,day_number,status,end_request_id,
   ended_by,roster_count,roster_hash)
 VALUES(x.tournament_id,ev,x.club_id,1,'bagging',gen_random_uuid(),x.owner_id,1,repeat('a',32));
 SET LOCAL ROLE service_role;
 r:=public.assistant_register_quote(x.club_id,111,91,x.tournament_id,707,sent);
 IF (r IS NULL) IS DISTINCT FROM guarded THEN RAISE EXCEPTION 'ended flight quote'; END IF;
 IF guarded THEN
   IF public.assistant_register_confirm(x.club_id,111,91,quote) IS NOT NULL
   THEN RAISE EXCEPTION 'ended flight confirmed'; END IF;
 END IF;
 RESET ROLE;
 IF guarded THEN
   IF has_function_privilege('authenticated','public.assistant_flight_allows_purchase(uuid,uuid,text,uuid)','EXECUTE')
   OR has_function_privilege('service_role','public.assistant_flight_allows_purchase(uuid,uuid,text,uuid)','EXECUTE')
   OR has_function_privilege('anon','public.assistant_flight_allows_purchase(uuid,uuid,text,uuid)','EXECUTE')
   THEN RAISE EXCEPTION 'internal terms helper exposed'; END IF;
 END IF;
 IF EXISTS(SELECT FROM public.tournament_registrations WHERE tournament_id=fin OR player_id=bid)
 OR EXISTS(SELECT FROM public.cashier_buyin_movements WHERE tournament_id=fin)
 THEN RAISE EXCEPTION 'unexpected final order'; END IF;
END $$;
ROLLBACK;
