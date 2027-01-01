-- Pending CRITICAL. Requires reception_staff_v1 and the reviewed notification outbox.
-- The owner selects the recipient and shift start. This never records attendance.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='20s';

CREATE TABLE private.reception_shift_notices_v1 (
  actor_id uuid NOT NULL,
  request_id uuid NOT NULL,
  club_id uuid NOT NULL,
  recipient_id uuid NOT NULL,
  membership_revision integer NOT NULL CHECK (membership_revision > 0),
  shift_start timestamptz NOT NULL,
  notification_id uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (actor_id, request_id),
  UNIQUE (club_id, recipient_id, shift_start)
);
ALTER TABLE private.reception_shift_notices_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.reception_shift_notices_v1 FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION private.require_reception_outbox_v1() RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF to_regclass('private.notification_push_outbox_v1') IS NULL
    OR NOT EXISTS (
      SELECT 1 FROM pg_trigger WHERE tgrelid='public.notifications'::regclass
        AND tgfoid='public.fn_dispatch_push()'::regprocedure AND tgenabled='O' AND tgtype=5
    )
    OR EXISTS (
      SELECT 1 FROM pg_trigger WHERE tgrelid='public.notifications'::regclass
        AND NOT tgisinternal AND tgenabled IN ('O','A') AND (tgtype & 4)=4
        AND tgfoid <> 'public.fn_dispatch_push()'::regprocedure
    )
    OR (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
        FROM pg_proc WHERE oid='public.fn_dispatch_push()'::regprocedure)
        IS DISTINCT FROM 'dac4301e2f7d9daafbac6ad598a0e4cedeb8496dc8cf1128adc839b3fccbeeba'
    OR (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
        FROM pg_proc WHERE oid='private.notification_push_payload_v1(public.notifications)'::regprocedure)
        IS DISTINCT FROM 'e41e5c41fbca3d71c665791776490b09824951b348b31ab4224574693b7f8e0b'
  THEN RAISE EXCEPTION 'reception_outbox_required' USING ERRCODE='55000'; END IF;
END $$;
REVOKE ALL ON FUNCTION private.require_reception_outbox_v1() FROM PUBLIC,anon,authenticated,service_role;
SELECT private.require_reception_outbox_v1();

CREATE FUNCTION public.send_reception_shift_notice_v1(
  p_club_id uuid, p_recipient_id uuid, p_expected_revision integer,
  p_shift_start timestamptz, p_request_id uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  actor uuid := public._reception_owner_actor_v1(p_club_id);
  club_name text;
  receipt private.reception_shift_notices_v1%ROWTYPE;
  replayed boolean;
BEGIN
  IF p_recipient_id IS NULL OR p_expected_revision IS NULL OR p_expected_revision < 1
    OR p_request_id IS NULL OR p_shift_start IS NULL OR NOT isfinite(p_shift_start)
    OR date_trunc('minute', p_shift_start) <> p_shift_start
  THEN RAISE EXCEPTION 'invalid_shift_notice' USING ERRCODE='22023'; END IF;

  SELECT c.name INTO club_name FROM public.clubs c
    WHERE c.id=p_club_id AND c.owner_id=actor FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'club_owner_required' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.club_reception_staff s JOIN auth.users u ON u.id=s.user_id
    WHERE s.club_id=p_club_id AND s.user_id=p_recipient_id AND s.enabled
      AND s.revision=p_expected_revision AND u.deleted_at IS NULL AND u.is_anonymous IS NOT TRUE
      AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp()) FOR SHARE OF s,u;
  IF NOT FOUND THEN RAISE EXCEPTION 'reception_assignment_changed' USING ERRCODE='PT409'; END IF;

  INSERT INTO private.reception_shift_notices_v1
    (actor_id,request_id,club_id,recipient_id,membership_revision,shift_start,notification_id)
    VALUES(actor,p_request_id,p_club_id,p_recipient_id,p_expected_revision,p_shift_start,gen_random_uuid())
    ON CONFLICT DO NOTHING RETURNING * INTO receipt;
  replayed := NOT FOUND;
  IF replayed THEN
    SELECT * INTO receipt FROM private.reception_shift_notices_v1
      WHERE actor_id=actor AND request_id=p_request_id AND club_id=p_club_id
        AND recipient_id=p_recipient_id AND membership_revision=p_expected_revision AND shift_start=p_shift_start;
    IF NOT FOUND THEN RAISE EXCEPTION 'shift_notice_conflict' USING ERRCODE='PT409'; END IF;
  ELSE
    PERFORM private.require_reception_outbox_v1();
    INSERT INTO public.notifications(id,user_id,type,title,body,data)
    VALUES(receipt.notification_id,p_recipient_id,'system_announcement','Bàn giao ca lễ tân',
      format('%s · Ca %s (UTC+7). Vui lòng kiểm tra hàng chờ đăng ký tại quầy.',
        club_name,to_char(p_shift_start AT TIME ZONE 'Asia/Ho_Chi_Minh','HH24:MI DD/MM/YYYY')),
      jsonb_build_object('kind','reception_shift_notice_v1','club_id',p_club_id,'shift_start',p_shift_start));
    IF NOT EXISTS (SELECT 1 FROM private.notification_push_outbox_v1 WHERE notification_id=receipt.notification_id)
    THEN RAISE EXCEPTION 'shift_notice_not_queued'; END IF;
  END IF;
  PERFORM public._reception_owner_actor_v1(p_club_id);
  RETURN to_jsonb(receipt) || jsonb_build_object('replayed',replayed);
END $$;

REVOKE ALL ON FUNCTION public.send_reception_shift_notice_v1(uuid,uuid,integer,timestamptz,uuid)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.send_reception_shift_notice_v1(uuid,uuid,integer,timestamptz,uuid)
  TO authenticated;
COMMIT;
