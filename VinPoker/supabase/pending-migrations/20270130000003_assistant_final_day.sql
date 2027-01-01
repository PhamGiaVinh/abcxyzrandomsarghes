BEGIN;
CREATE OR REPLACE FUNCTION public.assistant_registration_status(p_club uuid,p_actor uuid,p_registration uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; evidence jsonb; qual record; current_seat jsonb;
BEGIN
 result:=public.assistant_registration_before_collection(p_club,p_actor,p_registration);
 IF result IS NULL THEN RETURN NULL; END IF;
 SELECT public.cashier_registration_evidence_v1(p_club,r.tournament_id,p_actor,p_registration)
 INTO evidence FROM public.tournament_registrations r WHERE r.id=p_registration;
 IF evidence IS NULL THEN RETURN NULL; END IF;
 -- An ended flight retains its seat and payment records through bagging.
 -- Never infer qualification or a Final Day seat from the original entry.
 IF EXISTS(SELECT FROM public.tournament_registrations r
   JOIN public.multi_day_flight_ends_v1 f ON f.flight_tournament_id=r.tournament_id
   WHERE r.id=p_registration AND r.club_id=p_club AND r.player_id=p_actor) THEN
   result:=(result-'tableNumber'-'seatNumber') || jsonb_build_object('seat','flight_ended');
   -- A paid flight is never itself a Final Day entry. Require the exact
   -- locked source bag, independent final participation and live Floor proof.
   IF evidence->>'payment'='confirmed' AND evidence->>'collection' IN ('matched','no_charge')
      AND evidence->>'refund' IS NULL THEN
     SELECT p.id,p.final_tournament_id,p.source_bags,l.source_hash,p.event_id,t.registration_closed_at
       INTO qual FROM public.tournament_registrations r
     JOIN public.tournaments a ON a.id=r.tournament_id AND a.club_id=r.club_id AND a.phase='flight'
     JOIN public.multi_day_flight_ends_v1 f ON f.flight_tournament_id=a.id AND f.club_id=p_club
       AND f.event_id=a.event_id AND f.status='locked'
     JOIN public.multi_day_qualification_locks_v1 l ON l.event_id=f.event_id AND a.id=ANY(l.flight_ids)
     JOIN public.multi_day_package_release_v1 gate ON gate.id AND gate.enabled AND p_club=ANY(gate.allowed_club_ids)
     JOIN public.tournament_events ev ON ev.id=l.event_id AND ev.club_id=p_club
     JOIN public.multi_day_final_participations_v1 p ON p.event_id=ev.id AND p.player_id=p_actor
       AND p.final_tournament_id=ev.final_tournament_id
     JOIN public.tournaments t ON t.id=p.final_tournament_id AND t.club_id=p_club AND t.event_id=ev.id
       AND t.phase='final' AND t.deleted_at IS NULL AND t.status NOT IN ('cancelled','completed')
     JOIN public.multi_day_flight_roster_v1 ro ON ro.flight_tournament_id=a.id AND ro.player_id=p_actor
     JOIN public.tournament_entries e ON e.id=ro.entry_id AND e.registration_id=r.id
       AND e.tournament_id=a.id AND e.player_id=p_actor
     WHERE r.id=p_registration AND r.club_id=p_club AND r.player_id=p_actor AND r.cashier_seating_error IS NULL
       AND EXISTS(SELECT FROM public.chip_bag b WHERE b.tournament_id=a.id AND b.club_id=p_club
         AND b.day_number=f.day_number AND b.player_id=p_actor AND b.sealed AND b.multi_day_roster_hash=f.roster_hash
         AND b.multi_day_revision=b.multi_day_sealed_version AND p.source_bags @> jsonb_build_array(
           jsonb_build_object('flightId',a.id,'sourceEntryId',e.id,'bagId',b.id,
             'bagVersion',b.multi_day_sealed_version,'stack',b.total_value)));
     IF FOUND THEN
       IF qual.registration_closed_at IS NULL AND NOT EXISTS(SELECT FROM public.multi_day_final_seatings_v1 WHERE participation_id=qual.id)
         AND NOT EXISTS(SELECT FROM public.tournament_entries WHERE tournament_id=qual.final_tournament_id AND player_id=p_actor)
         AND NOT EXISTS(SELECT FROM public.tournament_seats WHERE tournament_id=qual.final_tournament_id AND player_id=p_actor)
       THEN result:=result || '{"finalDay":{"seat":"waiting"}}'::jsonb;
       ELSE
         SELECT jsonb_build_object('seat','current','tableNumber',d.table_number,'seatNumber',d.seat_number)
         INTO current_seat FROM public.multi_day_final_seatings_v1 m
         JOIN public.tournament_entries e ON e.id=m.entry_id AND e.tournament_id=m.final_tournament_id
           AND e.player_id=m.player_id AND e.status='seated'
         JOIN public.tournament_seats s ON s.id=e.seat_id AND s.seat_number=e.seat_number AND s.entry_id=e.id
           AND s.tournament_id=e.tournament_id AND s.player_id=e.player_id AND s.entry_number=e.entry_no
           AND s.is_active AND s.status='active'
         JOIN public.tournament_tables t ON t.id=s.tournament_table_id AND t.tournament_id=e.tournament_id
           AND t.game_table_id=e.table_id AND t.table_session_id=s.table_session_id AND t.status='active'
         JOIN public.game_tables g ON g.id=t.game_table_id AND g.club_id=p_club
         JOIN public.table_sessions z ON z.id=t.table_session_id AND z.club_id=p_club AND z.game_table_id=g.id
           AND z.tournament_id=t.tournament_id AND z.session_type='tournament' AND z.closed_at IS NULL
         JOIN public.seat_draw_receipts d ON d.entry_id=e.id AND d.player_id=e.player_id
           AND d.tournament_id=e.tournament_id AND d.table_id=g.id AND d.table_number=t.table_number
           AND d.seat_id=s.id AND d.seat_number=s.seat_number AND d.status IN ('issued','printed') AND d.cancelled_at IS NULL
         WHERE m.participation_id=qual.id AND m.player_id=p_actor AND m.final_tournament_id=qual.final_tournament_id
           AND m.source_hash=qual.source_hash AND m.source_bags=qual.source_bags
           AND (SELECT count(*) FROM public.tournament_entries WHERE tournament_id=e.tournament_id AND player_id=p_actor AND status='seated')=1
           AND (SELECT count(*) FROM public.tournament_seats WHERE tournament_id=e.tournament_id AND player_id=p_actor AND is_active)=1
           AND (SELECT count(*) FROM public.seat_draw_receipts WHERE entry_id=e.id AND status IN ('issued','printed') AND cancelled_at IS NULL)=1
           AND (SELECT count(*) FROM public.seat_assignment_history h
             WHERE h.entry_id=e.id AND h.tournament_id=e.tournament_id AND h.player_id=p_actor
             AND h.to_table_id=g.id AND h.to_table_number=t.table_number AND h.to_seat_number=s.seat_number
             AND ((d.id=m.receipt_id AND s.id=m.seat_id AND h.reason='day2_seat'
               AND h.metadata @> jsonb_build_object('eventId',qual.event_id,'sourceBags',qual.source_bags,'seedRevision',m.seed_revision))
             OR (d.id<>m.receipt_id AND s.id<>m.seat_id AND h.metadata->>'destination_session_id'=z.id::text
               AND h.metadata->>'to_tournament_table_id'=t.id::text
               AND (h.metadata->>'receipt_code'=d.receipt_code OR
                   (NOT h.metadata ? 'receipt_code' AND h.created_at=d.issued_at AND s.created_at=d.issued_at))
               AND jsonb_typeof(h.metadata->'chip_count_at_move')='number'
               AND CASE WHEN h.metadata->>'chip_count_at_move' ~ '^[0-9]{1,10}$'
                 THEN (h.metadata->>'chip_count_at_move')::bigint<=2147483647 ELSE false END)))=1;
         IF FOUND THEN result:=result||jsonb_build_object('finalDay',current_seat); END IF;
       END IF;
     END IF;
   END IF;
 END IF;
 -- Keep the verified Floor tuple separate from payment and omit extra web fields.
 RETURN result || (evidence - 'total' - 'refundedAt');
END $$;
COMMIT;
