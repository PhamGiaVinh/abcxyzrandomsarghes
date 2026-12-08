-- CRITICAL / HOLD. No delivery is enabled. Existing notification/push triggers stay intact.
BEGIN;
DO $$ BEGIN
  IF current_user<>'postgres' OR
    md5(replace(pg_get_functiondef('public.generate_owner_daily_digest_v3(uuid,date,uuid,text)'::regprocedure),chr(13),''))<>'ae305741a85b83bf5500e200d5ba38b0' THEN
    RAISE EXCEPTION 'digest_delivery_source_drift';END IF;
  IF to_regclass('private.owner_digest_delivery_attempts_v3') IS NOT NULL
    OR to_regprocedure('private.deliver_owner_digest_inapp_v3()') IS NOT NULL
    OR EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='private.owner_digest_settings_v3'::regclass
      AND attname='notifications_enabled' AND NOT attisdropped) THEN RAISE EXCEPTION 'digest_delivery_collision';END IF;
END $$;
ALTER TABLE private.owner_digest_settings_v3 ADD COLUMN notifications_enabled boolean NOT NULL DEFAULT false;
CREATE TABLE private.owner_digest_delivery_attempts_v3(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES private.owner_digest_outbox_v3(event_id) ON DELETE RESTRICT,
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE RESTRICT,
  recipient_id uuid,notification_id uuid,
  status text NOT NULL CHECK(status IN('IN_APP_CREATED','SKIPPED','FAILED')),
  reason_code text,error_sqlstate text CHECK(error_sqlstate IS NULL OR error_sqlstate~'^[0-9A-Z]{5}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK((status='FAILED' AND error_sqlstate IS NOT NULL) OR (status<>'FAILED' AND error_sqlstate IS NULL)),
  CHECK((status='IN_APP_CREATED' AND recipient_id IS NOT NULL AND notification_id IS NOT NULL AND reason_code IS NULL)
    OR (status IN('SKIPPED','FAILED') AND notification_id IS NULL AND reason_code IS NOT NULL))
);
CREATE UNIQUE INDEX owner_digest_delivery_terminal_v3 ON private.owner_digest_delivery_attempts_v3(event_id)
  WHERE status IN('IN_APP_CREATED','SKIPPED');
CREATE INDEX owner_digest_delivery_retry_v3 ON private.owner_digest_delivery_attempts_v3(event_id,created_at DESC);
ALTER TABLE private.owner_digest_delivery_attempts_v3 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.owner_digest_delivery_attempts_v3 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER owner_digest_delivery_attempts_immutable_v3 BEFORE UPDATE OR DELETE ON private.owner_digest_delivery_attempts_v3
  FOR EACH ROW EXECUTE FUNCTION private.owner_digest_rows_immutable_v3();

CREATE FUNCTION private.deliver_owner_digest_inapp_v3()
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog,public,private AS $$
DECLARE candidate record;recipient uuid;enabled boolean;notice_id uuid;reason text;
  processed integer:=0;created integer:=0;skipped integer:=0;failed integer:=0;at_time timestamptz;
BEGIN
  IF current_user<>'postgres' THEN RAISE EXCEPTION 'digest_delivery_forbidden' USING ERRCODE='42501';END IF;
  IF NOT pg_try_advisory_xact_lock(hashtextextended('owner-digest-inapp-delivery-v3',0)) THEN
    RETURN jsonb_build_object('status','busy','processed',0);END IF;
  at_time:=clock_timestamp();
  FOR candidate IN
    SELECT o.event_id,o.artifact_id,o.club_id,s.business_date,s.revision,s.expires_at,retry.last_attempt
    FROM private.owner_digest_outbox_v3 o
    JOIN private.owner_digest_snapshots_v3 s ON s.artifact_id=o.artifact_id AND s.event_id=o.event_id
    JOIN private.owner_digest_settings_v3 cfg ON cfg.club_id=o.club_id AND cfg.notifications_enabled
    LEFT JOIN LATERAL(SELECT max(created_at) AS last_attempt FROM private.owner_digest_delivery_attempts_v3
      WHERE event_id=o.event_id) retry ON true
    WHERE NOT EXISTS(SELECT 1 FROM private.owner_digest_delivery_attempts_v3 a WHERE a.event_id=o.event_id AND a.status IN('IN_APP_CREATED','SKIPPED'))
      AND (retry.last_attempt IS NULL OR retry.last_attempt<=at_time-interval '15 minutes')
    ORDER BY retry.last_attempt NULLS FIRST,o.created_at,o.event_id LIMIT 50
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('owner-digest-day-v3|'||candidate.club_id::text||'|'||candidate.business_date::text,0));
    SELECT notifications_enabled INTO enabled FROM private.owner_digest_settings_v3 WHERE club_id=candidate.club_id FOR SHARE;
    IF NOT coalesce(enabled,false) THEN CONTINUE;END IF;
    -- Current persisted owner is selected after waits; no recipient comes from an event/client.
    SELECT owner_id INTO recipient FROM public.clubs WHERE id=candidate.club_id FOR SHARE;
    reason:=NULL;
    IF candidate.expires_at<=clock_timestamp() THEN reason:='SNAPSHOT_EXPIRED';
    ELSIF EXISTS(SELECT 1 FROM private.owner_digest_snapshots_v3 WHERE club_id=candidate.club_id
      AND business_date=candidate.business_date AND revision>candidate.revision) THEN reason:='SNAPSHOT_SUPERSEDED';
    ELSIF recipient IS NULL OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id=recipient) THEN reason:='NO_CURRENT_OWNER';END IF;
    processed:=processed+1;
    IF reason IS NOT NULL THEN
      INSERT INTO private.owner_digest_delivery_attempts_v3(event_id,club_id,recipient_id,status,reason_code)
        VALUES(candidate.event_id,candidate.club_id,recipient,'SKIPPED',reason);
      skipped:=skipped+1;CONTINUE;
    END IF;
    BEGIN
      notice_id:=gen_random_uuid();
      INSERT INTO public.notifications(id,user_id,type,title,body,data)
        VALUES(notice_id,recipient,'system_announcement','Báo cáo ngày đã sẵn sàng',
          'Mở báo cáo để xem nguồn và trạng thái dữ liệu. Số tạm tính chưa phải số đã chốt.',
          jsonb_build_object('kind','owner_daily_digest_ready_v3','club_id',candidate.club_id,
            'business_date',candidate.business_date,'artifact_id',candidate.artifact_id,
            'event_id',candidate.event_id,'revision',candidate.revision));
      -- This receipt proves the in-app row only. External push delivery is not asserted.
      INSERT INTO private.owner_digest_delivery_attempts_v3(event_id,club_id,recipient_id,notification_id,status)
        VALUES(candidate.event_id,candidate.club_id,recipient,notice_id,'IN_APP_CREATED');
      created:=created+1;
    EXCEPTION WHEN OTHERS THEN
      -- Do not expose trigger/network error bodies, credentials or SQL context.
      INSERT INTO private.owner_digest_delivery_attempts_v3(event_id,club_id,recipient_id,status,reason_code,error_sqlstate)
        VALUES(candidate.event_id,candidate.club_id,recipient,'FAILED','NOTIFICATION_WRITE_UNAVAILABLE',SQLSTATE);
      failed:=failed+1;
    END;
  END LOOP;
  RETURN jsonb_build_object('status','ok','processed',processed,'created',created,'skipped',skipped,'failed',failed);
END $$;
REVOKE ALL ON FUNCTION private.deliver_owner_digest_inapp_v3() FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
