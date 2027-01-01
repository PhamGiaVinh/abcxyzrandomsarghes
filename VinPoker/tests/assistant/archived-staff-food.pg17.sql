-- Only after archived-floor's disposable test with an active player.
BEGIN;
DO $$
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_setting('fixture.bot')<>'staff_food'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname='pg_net') THEN RAISE EXCEPTION 'wrong fixture'; END IF;
END $$;
-- The schema-only restore supplies a legacy claim stub. PostgREST 14 sets JSON claims.
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $auth$
 SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub',
   nullif(current_setting('request.jwt.claim.sub',true),''))::uuid
$auth$;
DO $$
DECLARE tour uuid; club uuid; proprietor uuid; staff uuid:=gen_random_uuid(); ticket uuid; request uuid:=gen_random_uuid(); job jsonb;
BEGIN
 SELECT id,owner_id INTO STRICT club,proprietor FROM public.clubs;
 INSERT INTO auth.users(id) VALUES(staff);
 INSERT INTO public.club_cashiers(club_id,user_id) VALUES(club,staff);
 INSERT INTO public.club_fnb_staff(club_id,user_id,kind,granted_by) VALUES(club,staff,'cashier',proprietor);
 SELECT id INTO STRICT tour FROM public.tournaments WHERE club_id=club;
 PERFORM set_config('request.jwt.claim.sub',proprietor::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',proprietor)::text,true);
 SET LOCAL ROLE authenticated;
 PERFORM public.assistant_set_agent(club,staff,true);
 -- The native F&B picker requires a live tournament, not only a seat.
 job:=public.floor_start_tournament_clock(tour);
 IF job->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'clock %', job->>'error'; END IF;
 RESET ROLE;
 INSERT INTO public.fnb_menu_items(club_id,name,price_vnd,tracks_inventory)
 VALUES(club,'TEST tea',15000,false);
 -- Simulate Telegram offer delivery, then use the real decision, assignment and reply path.
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,message_id,finished_at)
 VALUES('111:801',club,81,'vi','[]',true,'accepted',801,clock_timestamp());
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 PERFORM public.assistant_support_decision(club,'111:802',81,802,801,'vi',true);
 RESET ROLE;
 SELECT id INTO STRICT ticket FROM public.assistant_support_cases WHERE club_id=club AND chat_id=81;
 PERFORM set_config('request.jwt.claim.sub',staff::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff)::text,true);
 SET LOCAL ROLE authenticated;
 PERFORM public.assistant_case_action(club,ticket,'take','0');
 PERFORM public.assistant_staff_send(club,ticket,request,'TEST tea',public.assistant_inbox(club)#>>'{0,actionRevision}');
 RESET ROLE;
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 job:=public.assistant_claim_staff_reply(club,111);
 IF job->>'key' IS DISTINCT FROM request::text THEN RAISE EXCEPTION 'missing assignment'; END IF;
 PERFORM public.assistant_finish_staff_reply(club,request,(job->>'attempt')::uuid,803);
END $$;
COMMIT;
