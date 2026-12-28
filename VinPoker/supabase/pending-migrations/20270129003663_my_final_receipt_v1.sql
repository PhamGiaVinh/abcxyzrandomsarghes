-- HOLD. Deploy after checking Final seating, before the player UI.
BEGIN;
SET LOCAL lock_timeout='3s';
CREATE FUNCTION public.my_final_receipt_v1(p_tournament_id uuid)
RETURNS jsonb LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path=''
BEGIN ATOMIC
  SELECT jsonb_build_object(
    'tournamentId',t.id,'playerId',m.player_id,'receiptCode',r.receipt_code,
    'tableNumber',r.table_number,'seatNumber',r.seat_number,'seedStack',m.seed_stack
  )
  FROM public.multi_day_final_seatings_v1 m
  JOIN public.tournaments t ON t.id=m.final_tournament_id AND t.phase='final' AND t.deleted_at IS NULL
  JOIN public.tournament_entries e ON e.id=m.entry_id AND e.tournament_id=t.id
    AND e.player_id=m.player_id AND e.registration_id IS NULL AND e.status='seated'
  JOIN public.tournament_seats s ON s.id=e.seat_id AND s.entry_id=e.id AND s.player_id=e.player_id
    AND s.tournament_id=t.id AND s.is_active AND s.status='active'
  JOIN public.table_sessions ts ON ts.id=s.table_session_id AND ts.club_id=t.club_id
    AND ts.tournament_id=t.id AND ts.closed_at IS NULL
  JOIN public.seat_draw_receipts r ON r.entry_id=e.id AND r.player_id=m.player_id
    AND r.tournament_id=t.id AND r.seat_id=s.id AND r.table_id=ts.game_table_id
    AND r.seat_number=s.seat_number AND r.registration_id IS NULL
    AND r.table_number>0 AND r.receipt_code<>'' AND r.status='issued' AND r.cancelled_at IS NULL
  WHERE m.player_id=auth.uid() AND t.id=p_tournament_id
  ORDER BY r.issued_at DESC, r.id LIMIT 1;
END;
ALTER FUNCTION public.my_final_receipt_v1(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.my_final_receipt_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.my_final_receipt_v1(uuid) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
