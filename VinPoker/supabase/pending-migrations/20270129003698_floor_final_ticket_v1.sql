-- Requires reader 044 and Final Day seating 20270120000003.
-- Replace only its exact known body. Preserve the existing owner and grants.
BEGIN;
DO $patch$
DECLARE
 target regprocedure := 'public.get_floor_seat_ticket_v1(uuid,uuid,text)'::regprocedure;
 original text;
 definition text;
BEGIN
 PERFORM 'public.multi_day_final_seatings_v1'::regclass;
 SELECT prosrc, pg_catalog.pg_get_functiondef(oid) INTO STRICT original, definition
 FROM pg_catalog.pg_proc WHERE oid=target AND prosecdef;
 IF pg_catalog.md5(original) <> 'bf3f4fe3c9fff6f375037e933a5c02ce'
    OR pg_catalog.strpos(definition,original)=0 THEN
   RAISE EXCEPTION 'Unexpected Floor ticket reader revision';
 END IF;
 EXECUTE pg_catalog.replace(definition,original,$reader$
DECLARE
 actor uuid:=auth.uid(); tour public.tournaments%ROWTYPE;
 ticket public.seat_draw_receipts%ROWTYPE; seat public.tournament_seats%ROWTYPE;
 proof_count bigint; stack_at_issue bigint;
BEGIN
 IF actor IS NULL OR p_tournament_id IS NULL OR p_entry_id IS NULL
   OR p_receipt_code IS NULL OR length(p_receipt_code) NOT BETWEEN 1 AND 200 THEN
   RETURN pg_catalog.jsonb_build_object('ok',false,'error','invalid_request');
 END IF;
 SELECT * INTO tour FROM public.tournaments WHERE id=p_tournament_id;
 IF tour.id IS NULL OR NOT floor_private.floor_table_v3_actor_is_tournament_operator(actor,tour.club_id) THEN
   RETURN pg_catalog.jsonb_build_object('ok',false,'error','actor_not_allowed');
 END IF;
 SELECT * INTO ticket FROM public.seat_draw_receipts r
   WHERE r.tournament_id=tour.id AND r.entry_id=p_entry_id AND r.receipt_code=p_receipt_code;
 IF ticket.id IS NULL THEN RETURN pg_catalog.jsonb_build_object('ok',false,'error','ticket_not_found'); END IF;
 IF ticket.status NOT IN ('issued','printed') OR ticket.cancelled_at IS NOT NULL
   OR tour.status IN ('completed','cancelled') THEN
   RETURN pg_catalog.jsonb_build_object('ok',false,'error','ticket_not_current');
 END IF;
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
   RETURN pg_catalog.jsonb_build_object('ok',false,'error','ticket_not_current');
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
   UNION ALL
   -- The initial Final Day draw has a frozen seed, not a move audit.
   -- Count both sources together so conflicting proof still fails closed.
   SELECT fd.seed_stack
   FROM public.multi_day_final_seatings_v1 fd
   WHERE ticket.draw_type='initial'
     AND ticket.receipt_code='FD-'||pg_catalog.replace(ticket.id::text,'-','')
     AND fd.receipt_id=ticket.id AND fd.seat_id=seat.id
     AND fd.entry_id=p_entry_id AND fd.player_id=ticket.player_id
     AND fd.final_tournament_id=tour.id
 ) proof;
 IF proof_count<>1 OR stack_at_issue IS NULL OR stack_at_issue>2147483647 THEN
   RETURN pg_catalog.jsonb_build_object('ok',false,'error','ticket_proof_missing');
 END IF;
 RETURN pg_catalog.jsonb_build_object('ok',true,'tournament_id',tour.id,'entry_id',p_entry_id,
   'receipt_code',ticket.receipt_code,'status',ticket.status,'tournament_table_id',seat.tournament_table_id,
   'table_session_id',seat.table_session_id,'seat_id',seat.id,'table_number',ticket.table_number,
   'seat_number',ticket.seat_number,'player_name',ticket.display_name,'stack_at_issue',stack_at_issue,
   'tournament_name',tour.name,'issued_at',ticket.issued_at);
END $reader$);
END
$patch$;
COMMIT;
