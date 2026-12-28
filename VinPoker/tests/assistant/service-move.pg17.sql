-- Disposable state transition only. Retain old ticket history.
DO $$
DECLARE s public.tournament_seats; next_id uuid:=gen_random_uuid();
BEGIN
 SELECT ts.* INTO STRICT s FROM public.tournament_seats ts JOIN public.seat_draw_receipts r ON r.seat_id=ts.id
 WHERE r.receipt_code='SERVICE-SEAT';
 UPDATE public.tournament_seats SET is_active=false WHERE id=s.id;
 UPDATE public.seat_draw_receipts SET cancelled_at=now() WHERE seat_id=s.id;
 INSERT INTO public.tournament_seats(id,tournament_id,player_id,entry_id,table_id,seat_number,tournament_table_id,table_session_id)
 VALUES(next_id,s.tournament_id,s.player_id,s.entry_id,s.table_id,6,s.tournament_table_id,s.table_session_id);
 UPDATE public.tournament_entries SET seat_id=next_id,seat_number=6 WHERE id=s.entry_id;
 INSERT INTO public.seat_draw_receipts(tournament_id,entry_id,player_id,display_name,table_id,table_number,
   seat_id,seat_number,receipt_code,qr_payload,draw_type)
 VALUES(s.tournament_id,s.entry_id,s.player_id,'TEST',s.table_id,8,next_id,6,'SERVICE-MOVED','{}','manual');
END $$;
INSERT INTO public.seat_assignment_history(tournament_id,entry_id,player_id,to_table_id,to_table_number,
  to_seat_number,reason,draw_type,actor_user_id,metadata)
SELECT s.tournament_id,s.entry_id,s.player_id,s.table_id,8,6,'move','manual',c.owner_id,
 jsonb_build_object('to_tournament_table_id',s.tournament_table_id,'destination_session_id',s.table_session_id,
 'chip_count_at_move',30000,'receipt_code',r.receipt_code)
FROM public.tournament_seats s JOIN public.seat_draw_receipts r ON r.seat_id=s.id
JOIN public.tournaments t ON t.id=s.tournament_id JOIN public.clubs c ON c.id=t.club_id
WHERE r.receipt_code='SERVICE-MOVED';
