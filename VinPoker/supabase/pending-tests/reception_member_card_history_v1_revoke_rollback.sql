-- Owned TEST / exact approved recovery only. Preserve all cards and history.
BEGIN;
DO $$ BEGIN
 IF current_user<>'postgres' OR NOT EXISTS(SELECT 1 FROM pg_proc p
  WHERE p.oid=to_regprocedure('public.list_reception_member_card_history_v1(uuid,uuid,timestamptz,uuid)')
   AND pg_get_userbyid(p.proowner)='postgres' AND p.prosecdef
   AND md5(p.prosrc)='4ed8cf0c0e76d7db3809c1a6757b5953')
 THEN RAISE EXCEPTION 'reception_card_history_recovery_source_mismatch';END IF;
END $$;
REVOKE ALL ON FUNCTION public.list_reception_member_card_history_v1(uuid,uuid,timestamptz,uuid) FROM PUBLIC,anon,authenticated,service_role;
-- Keep the append-only audit trigger/index and all receipts. No DELETE/DROP.
COMMIT;
