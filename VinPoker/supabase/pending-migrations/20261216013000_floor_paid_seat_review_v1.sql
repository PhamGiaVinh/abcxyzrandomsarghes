-- Pending after V04 paid guards. Read-only Floor queue, no cashier or seating authority.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
CREATE FUNCTION public.get_floor_paid_seat_review_v1(p_club_id uuid,p_tournament_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  actor uuid := auth.uid();
  items jsonb;
BEGIN
  IF actor IS NULL OR floor_private.floor_table_v3_actor_is_tournament_operator(actor,p_club_id) IS NOT TRUE
    OR NOT EXISTS (SELECT 1 FROM public.tournaments t
      WHERE t.id=p_tournament_id AND t.club_id=p_club_id AND t.deleted_at IS NULL)
    OR public.cashier_tour_active_v1(p_club_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'registration_id',r.id,'reference_code',r.reference_code,
    'player_name',coalesce(m.full_name,p.display_name,'Người chơi'),
    'reason',CASE WHEN r.status='confirmed' THEN 'missing_receipt'
      WHEN r.cashier_seating_error IN ('starting_stack_missing','player_already_active','tournament_not_open')
      THEN r.cashier_seating_error ELSE 'seating_failed' END
  ) ORDER BY r.committed_at,r.id),'[]'::jsonb) INTO items
  FROM public.tournament_registrations r
  LEFT JOIN public.profiles p ON p.user_id=r.player_id
  LEFT JOIN LATERAL (
    SELECT cm.full_name FROM public.club_members cm
    WHERE cm.club_id=p_club_id AND cm.player_user_id=r.player_id
    ORDER BY cm.updated_at DESC,cm.id LIMIT 1
  ) m ON true
  WHERE r.club_id=p_club_id AND r.tournament_id=p_tournament_id
    AND ((r.status='pending' AND r.cashier_seating_error IS NOT NULL)
      OR (r.status='confirmed' AND NOT EXISTS (
        SELECT 1 FROM public.seat_draw_receipts s WHERE s.registration_id=r.id AND s.status IN ('issued','printed'))))
    AND (EXISTS (SELECT 1 FROM private.v04_commits_v1 c WHERE c.registration_id=r.id)
      OR EXISTS (SELECT 1 FROM public.cashier_buyin_movements b
        WHERE b.registration_id=r.id AND b.purpose='buyin' AND b.direction='in'))
    AND private.v04_registration_paid_v1(r.id)>=r.total_pay;

  RETURN jsonb_build_object('club_id',p_club_id,'tournament_id',p_tournament_id,'items',items);
END;
$$;
REVOKE ALL ON FUNCTION public.get_floor_paid_seat_review_v1(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.get_floor_paid_seat_review_v1(uuid,uuid) TO authenticated;
COMMIT;
