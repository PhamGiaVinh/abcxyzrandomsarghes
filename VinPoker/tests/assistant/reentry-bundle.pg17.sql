-- Quote food at a verified seat, then bust before selecting a joint quote.
BEGIN;
CREATE OR REPLACE FUNCTION public.is_tournament_registration_closed(uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
DO $$
DECLARE club uuid:='92000000-0000-4000-8000-000000000001';
 tour uuid; player uuid; owner_actor uuid; rid uuid; ref text;
 entry uuid:=gen_random_uuid(); seat uuid:=gen_random_uuid(); physical uuid:=gen_random_uuid();
 logical uuid:=gen_random_uuid(); session_id uuid:=gen_random_uuid(); slot uuid:=gen_random_uuid();
 sent bigint:=floor(extract(epoch FROM statement_timestamp()));
 meal uuid; jid uuid; reg uuid; result jsonb;
BEGIN
 SELECT t.id,r.player_id,r.id,r.reference_code,c.owner_id INTO STRICT tour,player,rid,ref,owner_actor
 FROM public.tournaments t JOIN public.clubs c ON c.id=t.club_id
 JOIN public.tournament_registrations r ON r.tournament_id=t.id WHERE c.id=club;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES(club,player,111,81,now()-interval '1 minute');
  UPDATE public.tournament_registrations SET status='confirmed' WHERE id=rid;
  INSERT INTO public.game_tables(id,club_id,table_number) VALUES(physical,club,7);
  INSERT INTO public.table_sessions VALUES(session_id,physical,tour,club,NULL);
  INSERT INTO public.tournament_tables(id,tournament_id,table_id,game_table_id,table_session_id,table_number)
    VALUES(logical,tour,physical,physical,session_id,7);
  INSERT INTO public.tournament_entries(id,tournament_id,player_id,entry_no,source,status,seat_id,seat_number)
    VALUES(entry,tour,player,1,'online','seated',seat,4);
  UPDATE public.tournament_entries SET registration_id=rid WHERE id=entry;
  INSERT INTO public.tournament_seats(id,tournament_id,player_id,entry_id,table_id,seat_number,tournament_table_id,table_session_id)
    VALUES(seat,tour,player,entry,physical,4,logical,session_id);
  INSERT INTO public.seat_draw_receipts(tournament_id,entry_id,player_id,display_name,table_id,table_number,
    seat_id,seat_number,receipt_code,qr_payload,draw_type)
    VALUES(tour,entry,player,'TEST',physical,7,seat,4,'TEST-SEAT','{}','manual');
  INSERT INTO public.fnb_settings VALUES(club,true);
  INSERT INTO public.fnb_table_qr_tokens(club_id,table_ref,token) VALUES(club,physical,'fixture');
  INSERT INTO public.seat_assignment_history(tournament_id,entry_id,player_id,to_table_id,to_table_number,
    to_seat_number,reason,draw_type,actor_user_id,metadata)
    VALUES(tour,entry,player,physical,7,4,'move','manual',owner_actor,
      jsonb_build_object('to_tournament_table_id',logical,'destination_session_id',session_id,
        'chip_count_at_move',30000,'receipt_code','TEST-SEAT'));
  INSERT INTO public.fnb_menu_items VALUES('91000000-0000-4000-8000-000000000003',club,'Tea',20000,true);
 INSERT INTO public.assistant_inventory(id,club_id,resource,kind,label,starts_at,capacity,price)
 VALUES(slot,club,gen_random_uuid(),'room','Twin',now()+interval '1 day',1,500);
 SET LOCAL ROLE service_role;
 PERFORM set_config('request.jwt.claim.role','service_role',true);
 meal:=(public.assistant_fnb_quote(club,111,81,ref,100,sent,
 '[{"menu_item_id":"91000000-0000-4000-8000-000000000003","qty":2}]')->>'id')::uuid;
 jid:=(public.assistant_journey_quote(club,111,81,101,sent,ARRAY[slot])->>'id')::uuid;
 IF meal IS NULL OR jid IS NULL THEN RAISE EXCEPTION 'missing quotes'; END IF;
 RESET ROLE;
 UPDATE public.tournament_seats SET is_active=false WHERE id=seat;
 UPDATE public.tournament_entries SET status='busted' WHERE id=entry;
 SET LOCAL ROLE service_role;
 reg:=(public.assistant_reentry_quote(club,111,81,tour,102,sent)->>'id')::uuid;
 IF reg IS NULL THEN RAISE EXCEPTION 'no reentry'; END IF;
 IF public.assistant_bundle_select(club,111,81,sent,'reentry+food') IS NOT NULL
 THEN RAISE EXCEPTION 'stale food preview'; END IF;
 result:=public.assistant_bundle_select(club,111,81,sent,'reentry');
 IF result#>>'{registration,id}' IS DISTINCT FROM reg::text THEN RAISE EXCEPTION 'no corrected preview'; END IF;
 result:=public.assistant_bundle_confirm(club,111,81,jid);
 IF result->>'status' IS DISTINCT FROM 'PARTIALLY_CONFIRMED' OR result#>>'{registration,status}' IS DISTINCT FROM 'NEEDS_REVIEW'
 OR result IS DISTINCT FROM public.assistant_bundle_confirm(club,111,81,jid)
 THEN RAISE EXCEPTION 'joint reentry'; END IF;
 RESET ROLE;
 IF EXISTS(SELECT FROM public.fnb_orders) OR (SELECT reserved FROM public.assistant_inventory WHERE id=slot)<>1
 OR (SELECT count(*) FROM public.tournament_registrations WHERE source_entry_id=entry)<>0
 THEN RAISE EXCEPTION 'reentry conservation'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS stale meal excluded, fixture registration conflict isolated, room confirmed once';
