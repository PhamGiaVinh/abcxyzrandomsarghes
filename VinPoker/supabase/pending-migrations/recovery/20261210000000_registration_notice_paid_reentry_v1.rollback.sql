-- CRITICAL / HOLD. Quiesce paid re-entry and notice intake before restoration.
-- Restores only the exact prior capture predicate; keeps all payment/receipt/
-- outbox/attempt history and the optional original620 Final Day carry branch.
BEGIN;
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='30s';
DO $restore$
DECLARE target regprocedure:='private.capture_registration_receipt_notice_v1()'::regprocedure;
 definition text:=replace(pg_get_functiondef(target),chr(13),'');metadata jsonb;
 original text:=$old$r.id=NEW.registration_id AND e.id=NEW.entry_id AND r.status='confirmed'$old$;
 patched text:=$new$r.id=NEW.registration_id AND e.id=NEW.entry_id
      AND (r.status='confirmed' OR (
        r.status='pending' AND r.source_entry_id IS NOT NULL AND r.cashier_paid_at IS NOT NULL
        AND r.price_snapshot IS NOT NULL AND r.total_pay>0
        AND private.v04_registration_paid_v1(r.id)>=r.total_pay
        AND NEW.draw_type='initial' AND e.entry_no>1
        AND NEW.qr_payload->>'reentry'='true'
        AND NEW.qr_payload->>'entry_no'=e.entry_no::text
        AND public.is_club_cashier(NEW.issued_by,club)
        AND EXISTS(SELECT 1 FROM public.tournament_entries source
          WHERE source.id=r.source_entry_id AND source.tournament_id=r.tournament_id
            AND source.player_id=r.player_id AND source.status='busted'
            AND source.entry_no<e.entry_no)
        AND EXISTS(SELECT 1 FROM public.tournament_seats seat
          JOIN public.tournament_tables tab ON tab.id=seat.tournament_table_id
            AND tab.tournament_id=NEW.tournament_id AND tab.game_table_id=NEW.table_id
            AND tab.table_number=NEW.table_number AND tab.status='active'
            AND tab.table_session_id=seat.table_session_id
          JOIN public.table_sessions session ON session.id=tab.table_session_id
            AND session.game_table_id=NEW.table_id AND session.tournament_id=NEW.tournament_id
            AND session.closed_at IS NULL
          JOIN public.tournament_chip_counts chips ON chips.tournament_id=e.tournament_id
            AND chips.player_id=e.player_id AND chips.entry_number=e.entry_no
            AND chips.chip_count=e.current_stack
          WHERE seat.id=NEW.seat_id AND seat.id=e.seat_id AND seat.entry_id=e.id
            AND seat.player_id=e.player_id AND seat.tournament_id=e.tournament_id
            AND seat.entry_number=e.entry_no AND seat.seat_number=NEW.seat_number
            AND seat.is_active AND seat.status='active' AND seat.chip_count=e.current_stack)
      ))$new$;
BEGIN
 IF current_user<>'postgres' OR md5(definition)NOT IN('9667e3a67b378f5bee8cafa967dd941b','12af949eba0841a82a6bb01e240fcd05')
 OR (SELECT proowner FROM pg_proc WHERE oid=target)IS DISTINCT FROM'postgres'::regrole
 OR has_function_privilege('anon',target,'EXECUTE')
 OR has_function_privilege('authenticated',target,'EXECUTE')
 OR has_function_privilege('service_role',target,'EXECUTE')
 OR (length(definition)-length(replace(definition,patched,'')))/length(patched)<>1
 THEN RAISE EXCEPTION 'registration_notice_paid_reentry_restore_drift';END IF;
 SELECT to_jsonb(p)-'prosrc'INTO metadata FROM pg_proc p WHERE oid=target;
 EXECUTE replace(definition,patched,original);
 IF (SELECT to_jsonb(p)-'prosrc'FROM pg_proc p WHERE oid=target)IS DISTINCT FROM metadata
 OR md5(replace(pg_get_functiondef(target),chr(13),''))NOT IN('7fc29da99c1280933dd2172f96519906','159a828849d53382c420c2b43b6fa325')
 THEN RAISE EXCEPTION 'registration_notice_paid_reentry_restore_failed';END IF;
END $restore$;
COMMIT;
