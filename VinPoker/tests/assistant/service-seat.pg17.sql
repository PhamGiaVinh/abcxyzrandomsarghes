-- One registration, synthetic floor and kitchen in the disposable HTTP database.
DO $$
DECLARE club uuid; tour uuid; player uuid; owner_actor uuid; rid uuid;
 physical uuid:=gen_random_uuid(); logical uuid:=gen_random_uuid(); session_id uuid:=gen_random_uuid();
 entry uuid:=gen_random_uuid(); seat uuid:=gen_random_uuid();
BEGIN
 SELECT r.id,r.club_id,r.tournament_id,r.player_id,c.owner_id INTO STRICT rid,club,tour,player,owner_actor
 FROM public.tournament_registrations r JOIN public.clubs c ON c.id=r.club_id
 WHERE r.reference_code=coalesce(current_setting('fixture.service_reference',true),'VINREGWAIT0001') AND r.status='pending';
 UPDATE public.tournament_registrations SET status='confirmed' WHERE id=rid;
  INSERT INTO public.game_tables(id,club_id,table_number) VALUES(physical,club,8);
  INSERT INTO public.table_sessions VALUES(session_id,physical,tour,club,NULL);
  INSERT INTO public.tournament_tables(id,tournament_id,table_id,game_table_id,table_session_id,table_number)
    VALUES(logical,tour,physical,physical,session_id,8);
  INSERT INTO public.tournament_entries(id,tournament_id,player_id,entry_no,source,status,seat_id,seat_number)
    VALUES(entry,tour,player,1,'online','seated',seat,4);
  UPDATE public.tournament_entries SET registration_id=rid WHERE id=entry;
  INSERT INTO public.tournament_seats(id,tournament_id,player_id,entry_id,table_id,seat_number,tournament_table_id,table_session_id)
    VALUES(seat,tour,player,entry,physical,4,logical,session_id);
  INSERT INTO public.seat_draw_receipts(tournament_id,entry_id,player_id,display_name,table_id,table_number,
    seat_id,seat_number,receipt_code,qr_payload,draw_type)
    VALUES(tour,entry,player,'TEST',physical,8,seat,4,'SERVICE-SEAT','{}','manual');
  INSERT INTO public.fnb_table_qr_tokens(club_id,table_ref,token) VALUES(club,physical,'fixture-service');
  INSERT INTO public.seat_assignment_history(tournament_id,entry_id,player_id,to_table_id,to_table_number,
    to_seat_number,reason,draw_type,actor_user_id,metadata)
    VALUES(tour,entry,player,physical,8,4,'move','manual',owner_actor,
      jsonb_build_object('to_tournament_table_id',logical,'destination_session_id',session_id,
        'chip_count_at_move',30000,'receipt_code','SERVICE-SEAT'));
END $$;
