-- Synthetic end markers only. Do not close a real flight or change the Floor roster.
BEGIN;
DO $$ BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname='pg_net') THEN RAISE EXCEPTION 'isolated archive required'; END IF;
END $$;
CREATE TEMP TABLE flight_report(club_id uuid,report jsonb);
CREATE TRIGGER capture BEFORE INSERT ON flight_report FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_paid_seats();
DO $$
DECLARE x record; ev uuid; old jsonb; proof jsonb; bot jsonb; dest jsonb; state text;
 phase text:=current_setting('fixture.flight'); ended text:=current_setting('fixture.ended');
 sent bigint:=floor(extract(epoch FROM statement_timestamp()));
BEGIN
 SELECT r.id,r.club_id,r.player_id,r.tournament_id,upper(r.reference_code) ref,e.table_id,c.owner_id,l.id binding
 INTO STRICT x FROM public.tournament_registrations r
 JOIN public.tournament_entries e ON e.registration_id=r.id AND e.status='seated' AND e.seat_number=4
 JOIN public.clubs c ON c.id=r.club_id
 JOIN public.assistant_links l ON l.club_id=r.club_id AND l.actor=r.player_id AND l.bot=111 AND l.chat=81 AND l.revoked_at IS NULL;
 INSERT INTO public.fnb_settings(club_id,guest_order_enabled) VALUES(x.club_id,true)
 ON CONFLICT(club_id) DO UPDATE SET guest_order_enabled=true;
 INSERT INTO public.fnb_table_qr_tokens(club_id,table_ref,token,created_by)
 SELECT x.club_id,x.table_id,gen_random_uuid()::text,x.owner_id WHERE NOT EXISTS
 (SELECT FROM public.fnb_table_qr_tokens WHERE table_ref=x.table_id AND is_active AND revoked_at IS NULL);
 old:=public.assistant_registration_status(x.club_id,x.player_id,x.id);
 IF (old @> '{"seat":"current","seatNumber":4,"collection":"matched"}') IS NOT TRUE
 OR public.assistant_fnb_destination(x.club_id,x.binding,x.id) IS NULL THEN RAISE EXCEPTION 'missing positive control'; END IF;
 INSERT INTO public.tournament_events(club_id,name) VALUES(x.club_id,'TEST flight marker') RETURNING id INTO ev;
 INSERT INTO public.multi_day_flight_ends_v1(flight_tournament_id,event_id,club_id,day_number,status,end_request_id,
   ended_by,roster_count,roster_hash,locked_at)
 VALUES(x.tournament_id,ev,x.club_id,1,ended,gen_random_uuid(),x.owner_id,1,repeat('a',32),
   CASE WHEN ended='locked' THEN now() END);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',x.player_id)::text,true);
 SET LOCAL ROLE authenticated;
 proof:=public.assistant_my_registration(x.club_id,x.id);
 RESET ROLE;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 bot:=public.assistant_ticket(x.club_id,111,81,x.ref,sent);
 RESET ROLE;
 IF proof IS DISTINCT FROM bot OR proof IS NULL THEN RAISE EXCEPTION 'ticket disagreement'; END IF;
 dest:=public.assistant_fnb_destination(x.club_id,x.binding,x.id);
 INSERT INTO flight_report VALUES(x.club_id,jsonb_build_object('registrations',jsonb_build_object('paid',jsonb_build_array(x.id))))
 RETURNING report#>>ARRAY['registrations','seatCheck','states',x.id::text] INTO state;
 IF phase='before' THEN
   IF proof IS DISTINCT FROM old OR state IS DISTINCT FROM 'seated' OR dest IS NULL THEN RAISE EXCEPTION 'baseline changed'; END IF;
 ELSIF phase='after' THEN
   IF proof IS DISTINCT FROM ((old-'tableNumber'-'seatNumber')||'{"seat":"flight_ended"}'::jsonb)
   OR state IS DISTINCT FROM 'closed' OR dest IS NOT NULL THEN RAISE EXCEPTION 'stale flight % %',ended,state; END IF;
 ELSE RAISE EXCEPTION 'unknown phase'; END IF;
END $$;
ROLLBACK;
