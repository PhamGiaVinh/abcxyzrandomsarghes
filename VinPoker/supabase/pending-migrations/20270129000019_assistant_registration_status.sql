-- Rollback: revoke both readers. No writes or changes to Floor authority.
BEGIN;
CREATE FUNCTION public.assistant_registration_status(p_club uuid,p_actor uuid,p_registration uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
 reg public.tournament_registrations; tour public.tournaments;
 paid numeric; remaining numeric; refund text; payment text; seating text:='unverified';
 p_entry_id uuid; ticket public.seat_draw_receipts; seat public.tournament_seats;
 proof_count bigint; stack_at_issue bigint; result jsonb;
BEGIN
 SELECT * INTO reg FROM public.tournament_registrations WHERE id=p_registration AND club_id=p_club AND player_id=p_actor;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT t.* INTO tour FROM public.tournaments t JOIN public.clubs c ON c.id=t.club_id
 WHERE t.id=reg.tournament_id AND t.club_id=p_club AND c.status='approved' AND t.deleted_at IS NULL;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT sum(applied_amount) INTO paid FROM public.cashier_buyin_movements
 WHERE registration_id=reg.id AND club_id=p_club AND tournament_id=tour.id AND purpose='buyin' AND direction='in';
 SELECT status INTO refund FROM public.cashier_refund_requests
 WHERE registration_id=reg.id AND club_id=p_club AND tournament_id=tour.id;
 IF paid IS NOT NULL AND reg.total_pay IS NOT NULL THEN remaining:=greatest(0,reg.total_pay-paid); END IF;
 payment:=CASE WHEN refund='paid' THEN 'refunded'
 WHEN reg.status='confirmed' THEN 'confirmed'
 WHEN remaining IS NULL THEN 'unverified'
 WHEN remaining>0 THEN 'partial'
 WHEN reg.status='pending' AND reg.cashier_seating_error IS NULL THEN 'paid_waiting_seat'
 ELSE 'paid_review' END;
 IF refund IS NOT NULL OR reg.status NOT IN ('pending','confirmed') OR tour.status IN ('completed','cancelled')
 OR reg.cashier_seating_error IS NOT NULL THEN seating:='review';
 ELSIF payment='paid_waiting_seat' THEN seating:='waiting';
 ELSIF reg.status='confirmed' THEN seating:='review';
 END IF;
 result:=jsonb_build_object('registration',reg.status,'payment',payment,'seat',seating,
 'refund',refund,'received',paid::text,'remaining',CASE WHEN refund IS NULL AND reg.status='pending' THEN remaining::text END,'reentry',reg.source_entry_id IS NOT NULL);
 IF reg.status IS DISTINCT FROM 'confirmed' OR refund IS NOT NULL OR reg.cashier_seating_error IS NOT NULL
 OR tour.status IN ('completed','cancelled') THEN RETURN result; END IF;
 SELECT e.id INTO p_entry_id FROM public.tournament_entries e WHERE e.registration_id=reg.id
 AND e.tournament_id=tour.id AND e.player_id=p_actor AND e.status='seated';
 IF NOT FOUND OR (SELECT count(*) FROM public.tournament_entries e WHERE e.tournament_id=tour.id
 AND e.player_id=p_actor AND e.status='seated')<>1 THEN RETURN result; END IF;
 SELECT * INTO ticket FROM public.seat_draw_receipts r WHERE r.tournament_id=tour.id AND r.entry_id=p_entry_id
 AND r.player_id=p_actor AND r.status IN ('issued','printed') AND r.cancelled_at IS NULL;
 IF NOT FOUND THEN RETURN result; END IF;
 -- Same tuple, active session and audit proof as Floor v1. Never return stack, identity or QR.
 SELECT s.* INTO seat FROM public.tournament_seats s
 JOIN public.tournament_entries e ON e.id=s.entry_id AND e.tournament_id=s.tournament_id
   AND e.player_id=s.player_id AND e.entry_no=s.entry_number
   AND e.seat_id=s.id AND e.seat_number=s.seat_number AND e.status='seated'
 JOIN public.tournament_tables t ON t.id=s.tournament_table_id AND t.tournament_id=s.tournament_id
   AND t.table_session_id=s.table_session_id AND t.game_table_id=ticket.table_id
   AND t.table_number=ticket.table_number AND t.status='active'
 JOIN public.game_tables g ON g.id=t.game_table_id AND g.club_id=tour.club_id
 JOIN public.table_sessions ts ON ts.id=s.table_session_id AND ts.game_table_id=g.id
   AND ts.tournament_id=tour.id AND ts.club_id=tour.club_id AND ts.closed_at IS NULL
 WHERE s.id=ticket.seat_id AND s.entry_id=p_entry_id AND s.tournament_id=tour.id
   AND s.player_id=ticket.player_id AND s.seat_number=ticket.seat_number AND s.is_active
   AND s.status='active';
 IF seat.id IS NULL
   OR (SELECT count(*) FROM public.tournament_seats s WHERE s.entry_id=p_entry_id AND s.tournament_id=tour.id AND s.is_active)<>1
   OR (SELECT count(*) FROM public.seat_draw_receipts r WHERE r.entry_id=p_entry_id AND r.tournament_id=tour.id
       AND r.status IN ('issued','printed') AND r.cancelled_at IS NULL)<>1 THEN
   RETURN result;
 END IF;
 -- Canonical immediate-break audit predates receipt_code metadata. Bind that
 -- proof by exact seat incarnation, transaction time and destination tuple;
 -- ambiguity fails closed. Move/deferred audit also binds the server code.
 SELECT count(*),min(proof.stack) INTO proof_count,stack_at_issue FROM (
   SELECT CASE WHEN (a.metadata->>'chip_count_at_move') ~ '^[0-9]{1,10}$'
       AND pg_catalog.jsonb_typeof(a.metadata->'chip_count_at_move')='number'
     THEN (a.metadata->>'chip_count_at_move')::bigint END AS stack
   FROM public.seat_assignment_history a
   WHERE a.tournament_id=tour.id AND a.entry_id=p_entry_id AND a.player_id=ticket.player_id
     AND a.to_table_id=ticket.table_id AND a.to_table_number=ticket.table_number
     AND a.to_seat_number=ticket.seat_number
     AND a.metadata->>'to_tournament_table_id'=seat.tournament_table_id::text
     AND a.metadata->>'destination_session_id'=seat.table_session_id::text
     AND (a.metadata->>'receipt_code'=ticket.receipt_code
       OR (NOT a.metadata ? 'receipt_code' AND a.created_at=ticket.issued_at
         AND seat.created_at=ticket.issued_at))
 ) proof;
 IF proof_count<>1 OR stack_at_issue IS NULL OR stack_at_issue>2147483647 THEN
   RETURN result;
 END IF;
 RETURN result||jsonb_build_object('seat','current','tableNumber',ticket.table_number,'seatNumber',ticket.seat_number);
END $$;
CREATE FUNCTION public.assistant_my_registration(p_club uuid,p_registration uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT public.assistant_registration_status(p_club,auth.uid(),p_registration)
$$;
CREATE FUNCTION public.assistant_linked_registration(p_club uuid,p_bot bigint,p_chat bigint,p_binding uuid,p_registration uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT public.assistant_registration_status(p_club,public.assistant_link_actor(p_club,p_bot,p_chat,p_binding),p_registration)
$$;
REVOKE ALL ON FUNCTION public.assistant_registration_status(uuid,uuid,uuid),public.assistant_my_registration(uuid,uuid),
 public.assistant_linked_registration(uuid,bigint,bigint,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_my_registration(uuid,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.assistant_linked_registration(uuid,bigint,bigint,uuid,uuid) TO service_role;
COMMIT;
