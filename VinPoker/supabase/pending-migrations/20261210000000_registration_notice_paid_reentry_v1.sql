-- CRITICAL / HOLD. Canonical paid re-entry inserts its receipt before its
-- enclosing confirmation marks the registration confirmed. Capture that exact
-- fully funded generation; the existing worker still requires confirmed at
-- delivery. No notification/backfill/money write or permission change here.
-- Dependencies: original100 (or original620 carry extension),220,114/139/233.
-- Recovery: quiesce paid re-entry/notice intake, use the guarded forward
-- restoration in recovery/. Retain every receipt, payment and outbox event.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $patch$
DECLARE target regprocedure:='private.capture_registration_receipt_notice_v1()'::regprocedure;
 definition text:=replace(pg_get_functiondef(target),chr(13),'');before_metadata jsonb;
 anchor text:=$old$r.id=NEW.registration_id AND e.id=NEW.entry_id AND r.status='confirmed'$old$;
 replacement text:=$new$r.id=NEW.registration_id AND e.id=NEW.entry_id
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
 IF current_user<>'postgres' OR md5(definition)NOT IN(
    '7fc29da99c1280933dd2172f96519906','159a828849d53382c420c2b43b6fa325')
 OR (SELECT md5(replace(prosrc,chr(13),''))FROM pg_proc
      WHERE oid='public._assign_reentry_seat(uuid,uuid,uuid,uuid,uuid,text,integer)'::regprocedure)
      IS DISTINCT FROM'e9fe638ef857c549b69283326a91dcd9'
 OR (SELECT md5(replace(prosrc,chr(13),''))FROM pg_proc
      WHERE oid='public.confirm_reentry_and_assign_seat(uuid,uuid,text)'::regprocedure)
      IS DISTINCT FROM'be049df28a3fcbaf969494aee86efb7a'
 OR md5(replace(pg_get_functiondef(to_regprocedure('private.v04_registration_paid_v1(uuid)')),chr(13),''))
      IS DISTINCT FROM'39848a6c5466b391af322869bebeee05'
 OR (SELECT proowner FROM pg_proc WHERE oid=target)IS DISTINCT FROM'postgres'::regrole
 OR has_function_privilege('anon',target,'EXECUTE')
 OR has_function_privilege('authenticated',target,'EXECUTE')
 OR has_function_privilege('service_role',target,'EXECUTE')
 OR (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1
 THEN RAISE EXCEPTION 'registration_notice_paid_reentry_parent_drift';END IF;
 SELECT to_jsonb(p)-'prosrc' INTO before_metadata FROM pg_proc p WHERE oid=target;
 EXECUTE replace(definition,anchor,replacement);
 IF (SELECT to_jsonb(p)-'prosrc'FROM pg_proc p WHERE oid=target)IS DISTINCT FROM before_metadata
 OR replace(pg_get_functiondef(target),chr(13),'')IS DISTINCT FROM replace(definition,anchor,replacement)
 THEN RAISE EXCEPTION 'registration_notice_paid_reentry_authority_or_body_changed';END IF;
END $patch$;
COMMIT;
