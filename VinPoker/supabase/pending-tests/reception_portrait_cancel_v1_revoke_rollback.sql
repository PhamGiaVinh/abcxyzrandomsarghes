-- Endpoint recovery only. Keep cancellation column/CHECK/tombstones and thumbnails.
BEGIN;
DO $$ BEGIN
 IF current_user<>'postgres' OR (SELECT count(*) FROM pg_proc p WHERE pg_get_userbyid(p.proowner)='postgres' AND p.prosecdef AND ((p.oid=to_regprocedure('public.reception_portrait_receipt_v1(uuid,uuid,uuid)') AND md5(p.prosrc)='b572e0ae9a376861732c0e8e4773232d') OR
  (p.oid=to_regprocedure('public.cancel_reception_portrait_v1(uuid,uuid,uuid,uuid)') AND md5(p.prosrc)='067f0a3d9e67403755f52e953356db41')))<>2
  OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='floor_private.club_member_portrait_versions'::regclass AND conname='club_member_portrait_cancellation_state_v1' AND convalidated)
 THEN RAISE EXCEPTION 'reception_portrait_cancel_recovery_source_mismatch';END IF;
END $$;
REVOKE ALL ON FUNCTION public.reception_portrait_receipt_v1(uuid,uuid,uuid),public.cancel_reception_portrait_v1(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
-- Never remove the marker or CHECK: delayed uploads must remain cancelled.
COMMIT;
