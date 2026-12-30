-- CRITICAL pending. Mutually exclusive with 20261208010000.
-- Requires the paid stack projection from 20270128000139. Keep delivery disabled.
-- Recovery uses scripts/ops/registration-receipt-notice-compensation.sql.
-- Preserve receipts, chip projections, captured events and all attempts.
-- Existing push trigger and notification RLS are untouched. No historical receipt backfill.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $$ BEGIN
  IF current_user<>'postgres'
    OR md5(replace(pg_get_functiondef('public.cashier_try_seat_paid_v1(uuid,uuid)'::regprocedure),chr(13),'')) IS DISTINCT FROM '3dbd9d075dbd632fa9f508e04be0cb27'
    OR md5(replace(pg_get_functiondef('public.confirm_registration_and_assign_seat(uuid,uuid,text)'::regprocedure),chr(13),'')) IS DISTINCT FROM '733e94cb700aae49d1b44780bbe87161' THEN
    RAISE EXCEPTION 'receipt_notice_source_drift';END IF;
  IF to_regclass('private.registration_notice_outbox_v1') IS NOT NULL
    OR to_regclass('private.registration_notice_settings_v1') IS NOT NULL
    OR to_regclass('private.registration_notice_attempts_v1') IS NOT NULL
    OR to_regprocedure('private.capture_registration_receipt_notice_v1()') IS NOT NULL
    OR to_regprocedure('private.deliver_registration_receipt_notices_v1()') IS NOT NULL THEN
    RAISE EXCEPTION 'receipt_notice_catalog_collision';END IF;
END $$;
CREATE TABLE private.registration_notice_settings_v1(
  club_id uuid PRIMARY KEY REFERENCES public.clubs(id) ON DELETE RESTRICT,
  enabled boolean NOT NULL DEFAULT false
);
CREATE TABLE private.registration_notice_outbox_v1(
  receipt_id uuid PRIMARY KEY REFERENCES public.seat_draw_receipts(id) ON DELETE RESTRICT,
  event_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE RESTRICT,
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE RESTRICT,
  registration_id uuid NOT NULL REFERENCES public.tournament_registrations(id) ON DELETE RESTRICT,
  entry_id uuid NOT NULL REFERENCES public.tournament_entries(id) ON DELETE RESTRICT,
  player_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE private.registration_notice_attempts_v1(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES private.registration_notice_outbox_v1(event_id) ON DELETE RESTRICT,
  notification_id uuid,status text NOT NULL CHECK(status IN('IN_APP_CREATED','SKIPPED','FAILED')),
  reason_code text,error_sqlstate text CHECK(error_sqlstate IS NULL OR error_sqlstate~'^[0-9A-Z]{5}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK((status='IN_APP_CREATED' AND notification_id IS NOT NULL AND reason_code IS NULL AND error_sqlstate IS NULL)
    OR (status='SKIPPED' AND notification_id IS NULL AND reason_code IS NOT NULL AND error_sqlstate IS NULL)
    OR (status='FAILED' AND notification_id IS NULL AND reason_code IS NOT NULL AND error_sqlstate IS NOT NULL))
);
CREATE UNIQUE INDEX registration_notice_terminal_v1 ON private.registration_notice_attempts_v1(event_id)
  WHERE status IN('IN_APP_CREATED','SKIPPED');
CREATE INDEX registration_notice_retry_v1 ON private.registration_notice_attempts_v1(event_id,created_at DESC);
ALTER TABLE private.registration_notice_settings_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.registration_notice_outbox_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.registration_notice_attempts_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.registration_notice_settings_v1,private.registration_notice_outbox_v1,private.registration_notice_attempts_v1
  FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.registration_notice_immutable_v1() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'registration_notice_history_immutable';END $$;
REVOKE ALL ON FUNCTION private.registration_notice_immutable_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER registration_notice_outbox_immutable_v1 BEFORE UPDATE OR DELETE ON private.registration_notice_outbox_v1
  FOR EACH ROW EXECUTE FUNCTION private.registration_notice_immutable_v1();
CREATE TRIGGER registration_notice_attempts_immutable_v1 BEFORE UPDATE OR DELETE ON private.registration_notice_attempts_v1
  FOR EACH ROW EXECUTE FUNCTION private.registration_notice_immutable_v1();

CREATE FUNCTION private.capture_registration_receipt_notice_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,private AS $$
DECLARE club uuid;
BEGIN
  -- Legacy direct table writes retain their existing RLS behavior but are not
  -- trusted to originate notifications. Canonical RPCs run as their DB owner.
  IF current_user<>'postgres' OR NEW.status<>'issued' THEN RETURN NEW;END IF;
  SELECT club_id INTO club FROM public.tournaments WHERE id=NEW.tournament_id;
  IF club IS NULL THEN RETURN NEW;END IF;
  IF NOT EXISTS(SELECT 1 FROM public.tournament_registrations r JOIN public.tournament_entries e ON e.registration_id=r.id
    JOIN public.game_tables g ON g.id=e.table_id
    WHERE r.id=NEW.registration_id AND e.id=NEW.entry_id AND r.status='confirmed'
      AND r.tournament_id=NEW.tournament_id AND e.tournament_id=NEW.tournament_id
      AND r.player_id=NEW.player_id AND e.player_id=NEW.player_id AND g.club_id=club
      AND (r.club_id IS NULL OR r.club_id=club) AND e.table_id=NEW.table_id AND e.seat_id=NEW.seat_id) THEN
    RAISE EXCEPTION 'registration_notice_receipt_source_mismatch';END IF;
  INSERT INTO private.registration_notice_settings_v1(club_id) VALUES(club) ON CONFLICT(club_id) DO NOTHING;
  INSERT INTO private.registration_notice_outbox_v1(receipt_id,club_id,tournament_id,registration_id,entry_id,player_id)
    VALUES(NEW.id,club,NEW.tournament_id,NEW.registration_id,NEW.entry_id,NEW.player_id);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.capture_registration_receipt_notice_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER capture_registration_receipt_notice_v1 AFTER INSERT ON public.seat_draw_receipts
  FOR EACH ROW EXECUTE FUNCTION private.capture_registration_receipt_notice_v1();

-- Keep the financial/actor/seat transaction unchanged. Its issued receipt now
-- captures the authoritative notice; external push must not roll back a seat.
DO $patch$
DECLARE body text;definition text;patched text;start_at integer;end_at integer;acl aclitem[];
BEGIN
  SELECT prosrc,proacl INTO body,acl FROM pg_proc WHERE oid='public.cashier_try_seat_paid_v1(uuid,uuid)'::regprocedure;
  start_at:=position('    -- The row lock serializes this notice' IN body);
  end_at:=position('    RETURN v_result || jsonb_build_object(''payment_state'',''paid'',''seating_state'',''seated'');' IN body);
  IF start_at=0 OR end_at<=start_at OR (length(body)-length(replace(body,'INSERT INTO public.notifications','')))
    <>length('INSERT INTO public.notifications') THEN RAISE EXCEPTION 'receipt_notice_seating_seam_drift';END IF;
  patched:=left(body,start_at-1)||E'    -- Receipt trigger captures the notice without a network dependency.\n'||substr(body,end_at);
  definition:=pg_get_functiondef('public.cashier_try_seat_paid_v1(uuid,uuid)'::regprocedure);
  EXECUTE replace(definition,body,patched);
  IF (SELECT proacl FROM pg_proc WHERE oid='public.cashier_try_seat_paid_v1(uuid,uuid)'::regprocedure) IS DISTINCT FROM acl THEN
    RAISE EXCEPTION 'receipt_notice_seating_acl_changed';END IF;
END $patch$;

CREATE FUNCTION private.deliver_registration_receipt_notices_v1() RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog,public,private AS $$
DECLARE q record;receipt public.seat_draw_receipts%ROWTYPE;reg public.tournament_registrations%ROWTYPE;
  enabled boolean;reason text;notice_id uuid;processed integer:=0;created integer:=0;skipped integer:=0;failed integer:=0;
BEGIN
  IF current_user<>'postgres' THEN RAISE EXCEPTION 'registration_notice_worker_forbidden' USING ERRCODE='42501';END IF;
  IF NOT pg_try_advisory_xact_lock(hashtextextended('registration-receipt-notice-v1',0)) THEN
    RETURN jsonb_build_object('status','busy','processed',0);END IF;
  FOR q IN
    SELECT o.*,retry.last_attempt FROM private.registration_notice_outbox_v1 o
    JOIN private.registration_notice_settings_v1 cfg ON cfg.club_id=o.club_id AND cfg.enabled
    LEFT JOIN LATERAL(SELECT max(created_at) AS last_attempt FROM private.registration_notice_attempts_v1 WHERE event_id=o.event_id) retry ON true
    WHERE NOT EXISTS(SELECT 1 FROM private.registration_notice_attempts_v1 a WHERE a.event_id=o.event_id AND a.status IN('IN_APP_CREATED','SKIPPED'))
      AND (retry.last_attempt IS NULL OR retry.last_attempt<=clock_timestamp()-interval '15 minutes')
    ORDER BY retry.last_attempt NULLS FIRST,o.created_at,o.event_id LIMIT 50
  LOOP
    SELECT cfg.enabled INTO enabled FROM private.registration_notice_settings_v1 cfg WHERE cfg.club_id=q.club_id FOR SHARE;
    IF NOT coalesce(enabled,false) THEN CONTINUE;END IF;
    SELECT * INTO reg FROM public.tournament_registrations WHERE id=q.registration_id FOR SHARE;
    SELECT * INTO receipt FROM public.seat_draw_receipts WHERE id=q.receipt_id FOR SHARE;
    reason:=NULL;
    IF receipt.id IS NULL OR receipt.status<>'issued' OR reg.id IS NULL OR reg.status<>'confirmed' THEN reason:='RECEIPT_NOT_ACTIVE';
    ELSIF receipt.registration_id<>q.registration_id OR receipt.entry_id<>q.entry_id OR receipt.player_id<>q.player_id
      OR reg.player_id<>q.player_id OR receipt.tournament_id<>q.tournament_id OR reg.tournament_id<>q.tournament_id
      OR NOT EXISTS(SELECT 1 FROM public.tournaments t WHERE t.id=q.tournament_id AND t.club_id=q.club_id) THEN reason:='RECEIPT_SCOPE_CHANGED';
    ELSIF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=q.player_id) THEN reason:='RECIPIENT_NOT_ON_APP';END IF;
    processed:=processed+1;
    IF reason IS NOT NULL THEN
      INSERT INTO private.registration_notice_attempts_v1(event_id,status,reason_code) VALUES(q.event_id,'SKIPPED',reason);
      skipped:=skipped+1;CONTINUE;
    END IF;
    BEGIN
      notice_id:=gen_random_uuid();
      INSERT INTO public.notifications(id,user_id,type,title,body,data)
        VALUES(notice_id,q.player_id,'system_announcement','Phiếu đăng ký giải đã được cấp',
          'Mở giải để xem phiếu và trạng thái đăng ký hiện tại.',
          jsonb_build_object('kind','registration_seat_receipt_ready_v1','club_id',q.club_id,'tournament_id',q.tournament_id,
            'registration_id',q.registration_id,'entry_id',q.entry_id,'receipt_id',q.receipt_id,'event_id',q.event_id));
      INSERT INTO private.registration_notice_attempts_v1(event_id,notification_id,status) VALUES(q.event_id,notice_id,'IN_APP_CREATED');
      created:=created+1;
    EXCEPTION WHEN OTHERS THEN
      INSERT INTO private.registration_notice_attempts_v1(event_id,status,reason_code,error_sqlstate)
        VALUES(q.event_id,'FAILED','NOTIFICATION_WRITE_UNAVAILABLE',SQLSTATE);
      failed:=failed+1;
    END;
  END LOOP;
  RETURN jsonb_build_object('status','ok','processed',processed,'created',created,'skipped',skipped,'failed',failed);
END $$;
REVOKE ALL ON FUNCTION private.deliver_registration_receipt_notices_v1() FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
