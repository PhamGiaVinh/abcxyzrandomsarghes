INSERT INTO public.seat_assignment_history(tournament_id,entry_id,player_id,to_table_id,to_table_number,
  to_seat_number,reason,draw_type,actor_user_id,metadata)
SELECT s.tournament_id,s.entry_id,s.player_id,s.table_id,7,6,'move','manual',c.owner_id,
 jsonb_build_object('to_tournament_table_id',s.tournament_table_id,'destination_session_id',s.table_session_id,
 'chip_count_at_move',30000,'receipt_code',r.receipt_code)
FROM public.tournament_seats s JOIN public.seat_draw_receipts r ON r.seat_id=s.id
JOIN public.tournaments t ON t.id=s.tournament_id JOIN public.clubs c ON c.id=t.club_id
WHERE r.receipt_code='TEST-MOVED';
