-- HOLD. Requires the receipt outbox worker. Quiesce deliveries before applying.
-- Rollback with recovery/20261228150225_registration_notice_entry_label_v1.rollback.sql. No backfill or activation.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
DO $patch$
DECLARE
  target regprocedure := 'private.deliver_registration_receipt_notices_v1()'::regprocedure;
  original text;
  updated text;
  attrs jsonb;
BEGIN
  SELECT p.prosrc, jsonb_build_array(p.proowner,p.proacl,p.proconfig,p.prosecdef)
    INTO STRICT original, attrs FROM pg_proc p
    WHERE p.oid=target AND NOT p.prosecdef AND p.proowner='postgres'::regrole;
  updated := replace(original,chr(13),'');
  IF current_user <> 'postgres' OR
     encode(sha256(convert_to(updated,'UTF8')),'hex') <> 'f69849f12a32c07f05947bd35d6318fdbe88dacbd0c268f76462ac2f779ec1ab' THEN
    RAISE EXCEPTION 'registration_notice_label_parent_drift';
  END IF;
  updated := replace(updated,$from$DECLARE q record;$from$,$to$DECLARE entry_number integer;ended boolean;q record;$to$);
  updated := replace(updated,$from$      notice_id:=gen_random_uuid();$from$,$to$      SELECT e.entry_no,e.status='busted' INTO STRICT entry_number,ended
      FROM public.tournament_entries e
      WHERE e.id=q.entry_id AND e.registration_id=q.registration_id
        AND e.player_id=q.player_id AND e.tournament_id=q.tournament_id FOR SHARE;
      IF entry_number IS NULL OR entry_number<1 THEN RAISE EXCEPTION 'invalid_entry_number'; END IF;
      notice_id:=gen_random_uuid();$to$);
  updated := replace(updated,$from$'Phiếu đăng ký giải đã được cấp'$from$,$to$format('Phiếu đăng ký giải · Lượt %s%s',entry_number,CASE WHEN ended THEN ' · Đã kết thúc' ELSE '' END)$to$);
  IF encode(sha256(convert_to(updated,'UTF8')),'hex') <> 'bc3aa7c2f64d8fcae433f512e8db48cfc2737d0fad2f86bfdb852235eb05d32a' THEN
    RAISE EXCEPTION 'registration_notice_label_patch_drift';
  END IF;
  EXECUTE replace(pg_get_functiondef(target),original,updated);
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p WHERE p.oid=target AND p.prosrc=updated
      AND jsonb_build_array(p.proowner,p.proacl,p.proconfig,p.prosecdef)=attrs
  ) THEN
    RAISE EXCEPTION 'registration_notice_label_metadata_changed';
  END IF;
END $patch$;
COMMIT;
