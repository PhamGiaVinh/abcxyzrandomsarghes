-- CLI scaffold20261208041309; pending slot062000 after source/catalog check.
-- A canonical Final Day carry receipt has no new buy-in registration. Keep it
-- available without manufacturing a registration notice or blocking the seat.
-- Ordinary registration capture, delivery flags, RLS and financial facts stay
-- unchanged. No backfill or external notification is performed.
-- Recovery: suspend Final carry intake before a reviewed forward restoration
-- of the pinned capture body; preserve all carry receipts/seatings/history.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $migration$
DECLARE target regprocedure:='private.capture_registration_receipt_notice_v1()'::regprocedure;
 definition text:=replace(pg_get_functiondef(target),chr(13),'');
 before_metadata jsonb; after_metadata jsonb;
 anchor text:=$anchor$  IF club IS NULL THEN RETURN NEW;END IF;$anchor$;
 addition text:=$carry$
  -- Final carry entries are created only through the existing consumed-intent
  -- fences. Validate their exact frozen participation/current seed and live
  -- canonical entry/seat/session tuple; NULL registration alone proves nothing.
  IF NEW.registration_id IS NULL AND EXISTS(SELECT 1 FROM public.tournaments t
      WHERE t.id=NEW.tournament_id AND t.phase='final' AND t.event_id IS NOT NULL) THEN
    IF NEW.draw_type IS DISTINCT FROM 'initial'
      OR NEW.receipt_code IS DISTINCT FROM 'FD-'||replace(NEW.id::text,'-','')
      OR NEW.qr_payload IS DISTINCT FROM jsonb_build_object('v',1,'receipt_id',NEW.id,'entry_id',NEW.entry_id)
      OR NEW.issued_by IS DISTINCT FROM auth.uid()
      OR NOT EXISTS(
        SELECT 1 FROM public.tournaments t
        JOIN public.tournament_events event ON event.id=t.event_id
          AND event.final_tournament_id=t.id AND event.club_id=t.club_id
        JOIN public.multi_day_qualification_locks_v1 lock ON lock.event_id=event.id
        JOIN public.multi_day_qualification_rules_v1 rules ON rules.event_id=event.id
          AND rules.club_id=t.club_id AND rules.final_tournament_id=t.id
        JOIN public.multi_day_final_participations_v1 p ON p.event_id=event.id
          AND p.final_tournament_id=t.id AND p.player_id=NEW.player_id
        LEFT JOIN LATERAL (SELECT r.revised_stack FROM public.multi_day_final_stack_revisions_v1 r
          WHERE r.participation_id=p.id ORDER BY r.revision DESC LIMIT 1) revision ON true
        JOIN public.tournament_entries e ON e.id=NEW.entry_id AND e.tournament_id=t.id
          AND e.player_id=p.player_id AND e.registration_id IS NULL
          AND e.source='staff' AND e.entry_no=1 AND e.status='seated'
        JOIN public.tournament_seats s ON s.id=NEW.seat_id AND s.entry_id=e.id
          AND s.player_id=e.player_id AND s.tournament_id=t.id AND s.entry_number=1
          AND s.is_active AND s.status='active'
        JOIN public.tournament_tables tt ON tt.id=s.tournament_table_id
          AND tt.tournament_id=t.id AND tt.status='active' AND s.table_id=tt.id
          AND tt.table_session_id=s.table_session_id
        JOIN public.table_sessions session ON session.id=tt.table_session_id
          AND session.tournament_id=t.id AND session.game_table_id=tt.game_table_id
          AND session.closed_at IS NULL
        JOIN public.game_tables g ON g.id=tt.game_table_id AND g.club_id=t.club_id
        WHERE t.id=NEW.tournament_id AND t.club_id=club
          AND e.table_id=NEW.table_id AND e.table_id=g.id AND e.seat_id=s.id
          AND e.seat_number=NEW.seat_number AND s.seat_number=NEW.seat_number
          AND tt.table_number=NEW.table_number
          AND e.current_stack=coalesce(revision.revised_stack,p.carried_stack)
          AND s.chip_count=e.current_stack AND jsonb_array_length(p.source_bags)>0
          AND EXISTS(SELECT 1 FROM public.clubs c WHERE c.id=club
            AND (c.owner_id=auth.uid() OR public.is_club_floor(auth.uid(),club)))) THEN
      RAISE EXCEPTION 'registration_notice_receipt_source_mismatch';
    END IF;
    -- The authoritative FD receipt is retained. A buy-in notice requires a
    -- registration and must not mislabel a zero-buy-in carry as a purchase.
    RETURN NEW;
  END IF;
$carry$;
BEGIN
 IF current_user<>'postgres' OR md5(definition)<>'7fc29da99c1280933dd2172f96519906'
 OR md5(replace(pg_get_functiondef('private.multi_day_legacy_final_entry_fence_v1()'::regprocedure),chr(13),''))
    IS DISTINCT FROM '980041781aa11f67a7fdf77f1121c01e'
 OR (SELECT count(*) FROM pg_trigger WHERE tgfoid='private.multi_day_legacy_final_entry_fence_v1()'::regprocedure
      AND tgenabled='O' AND ((tgrelid='public.tournament_entries'::regclass AND tgname='multi_day_final_entry_fence_v1')
       OR (tgrelid='public.tournament_seats'::regclass AND tgname='multi_day_final_seat_fence_v1')))<>2
 OR (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 THEN
  RAISE EXCEPTION 'registration_notice_carry_parent_drift'; END IF;
 SELECT jsonb_build_object('owner',proowner,'definer',prosecdef,'config',proconfig,'acl',proacl::text,
  'volatility',provolatile,'args',proargtypes::text,'result',prorettype::text)
  INTO before_metadata FROM pg_proc WHERE oid=target;
 EXECUTE replace(definition,anchor,anchor||addition);
 SELECT jsonb_build_object('owner',proowner,'definer',prosecdef,'config',proconfig,'acl',proacl::text,
  'volatility',provolatile,'args',proargtypes::text,'result',prorettype::text)
  INTO after_metadata FROM pg_proc WHERE oid=target;
 IF before_metadata IS DISTINCT FROM after_metadata THEN
  RAISE EXCEPTION 'registration_notice_carry_authority_changed'; END IF;
END $migration$;
COMMIT;
