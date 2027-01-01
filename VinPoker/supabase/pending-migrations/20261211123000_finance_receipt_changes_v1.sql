-- CRITICAL / HOLD. Default-OFF frontend: VITE_FINANCE_RECEIPT_REALTIME_V1.
-- One immutable invalidation per club/transaction; no player, registration,
-- amount or price payload. Existing financial RPCs remain the source of truth.
-- Do not publish raw registrations: Postgres Changes cannot apply RLS to DELETE.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='20s';
SET LOCAL search_path=pg_catalog,public;
DO $guard$
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'finance_receipt_changes_actor'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime'
  AND pubowner='postgres'::regrole AND NOT puballtables AND pubinsert) THEN
  RAISE EXCEPTION 'finance_receipt_changes_publication_parent';
 END IF;
 -- Pin the owner/accountant/super-admin read authority that this signal mirrors.
 IF md5(replace(pg_get_functiondef('public.get_club_finance_summary(timestamptz,timestamptz,uuid)'::regprocedure),chr(13),''))
  IS DISTINCT FROM '2836fc44cbc74dcdbd47bffeaca387bd'
 OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='public.tournament_registrations'::regclass
  AND relowner='postgres'::regrole AND relrowsecurity)
 OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='public.cashier_refund_requests'::regclass
  AND relowner='postgres'::regrole AND relrowsecurity) THEN
  RAISE EXCEPTION 'finance_receipt_changes_source_authority_drift';
 END IF;
 IF to_regclass('public.finance_receipt_changes_v1') IS NOT NULL
 OR to_regprocedure('public.can_read_finance_receipt_changes_v1(uuid)') IS NOT NULL
 OR to_regprocedure('floor_private.capture_finance_receipt_change_v1()') IS NOT NULL
 OR to_regprocedure('floor_private.finance_receipt_change_immutable_v1()') IS NOT NULL
 OR EXISTS(SELECT 1 FROM pg_trigger WHERE tgname IN('finance_receipt_registration_change_v1','finance_receipt_refund_change_v1')) THEN
  RAISE EXCEPTION 'finance_receipt_changes_namespace_collision';
 END IF;
END $guard$;

CREATE TABLE public.finance_receipt_changes_v1(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),club_id uuid NOT NULL,
 source_transaction bigint NOT NULL,changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(club_id,source_transaction)
);
-- No new FK or per-club counter lock is added to an existing business writer.
-- Retain immutable signals on rollback; no automatic retention/deletion job.
ALTER TABLE public.finance_receipt_changes_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_receipt_changes_v1 FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.finance_receipt_changes_v1 TO authenticated;

CREATE FUNCTION public.can_read_finance_receipt_changes_v1(p_club_id uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS(SELECT 1 FROM public.clubs c WHERE c.id=p_club_id AND(
  c.owner_id=auth.uid()
  OR EXISTS(SELECT 1 FROM public.club_accountants a WHERE a.club_id=c.id AND a.user_id=auth.uid())
  OR EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=auth.uid() AND r.role='super_admin')))
$$;
REVOKE ALL ON FUNCTION public.can_read_finance_receipt_changes_v1(uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.can_read_finance_receipt_changes_v1(uuid) TO authenticated;
CREATE POLICY finance_receipt_changes_read_v1 ON public.finance_receipt_changes_v1
 FOR SELECT TO authenticated USING(public.can_read_finance_receipt_changes_v1(club_id));

CREATE FUNCTION floor_private.finance_receipt_change_immutable_v1() RETURNS trigger
 LANGUAGE plpgsql SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'finance_receipt_change_immutable' USING ERRCODE='55000';END $$;
REVOKE ALL ON FUNCTION floor_private.finance_receipt_change_immutable_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER finance_receipt_changes_immutable_v1 BEFORE UPDATE OR DELETE ON public.finance_receipt_changes_v1
 FOR EACH ROW EXECUTE FUNCTION floor_private.finance_receipt_change_immutable_v1();
CREATE TRIGGER finance_receipt_changes_no_truncate_v1 BEFORE TRUNCATE ON public.finance_receipt_changes_v1
 FOR EACH STATEMENT EXECUTE FUNCTION floor_private.finance_receipt_change_immutable_v1();

CREATE FUNCTION floor_private.capture_finance_receipt_change_v1() RETURNS trigger
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE before_club uuid;after_club uuid;target uuid;
BEGIN
 IF TG_TABLE_SCHEMA<>'public' OR TG_TABLE_NAME NOT IN('tournament_registrations','cashier_refund_requests') THEN
  RAISE EXCEPTION 'finance_receipt_change_source_invalid';
 END IF;
 IF TG_OP<>'INSERT' THEN
  before_club:=OLD.club_id;
  IF before_club IS NULL THEN SELECT club_id INTO before_club FROM public.tournaments WHERE id=OLD.tournament_id;END IF;
 END IF;
 IF TG_OP<>'DELETE' THEN
  after_club:=NEW.club_id;
  IF after_club IS NULL THEN SELECT club_id INTO after_club FROM public.tournaments WHERE id=NEW.tournament_id;END IF;
 END IF;
 FOR target IN SELECT DISTINCT x FROM unnest(ARRAY[before_club,after_club])x WHERE x IS NOT NULL ORDER BY x LOOP
  INSERT INTO public.finance_receipt_changes_v1(club_id,source_transaction) VALUES(target,pg_catalog.txid_current())
   ON CONFLICT(club_id,source_transaction) DO NOTHING;
 END LOOP;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION floor_private.capture_finance_receipt_change_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER finance_receipt_registration_change_v1
 AFTER INSERT OR DELETE OR UPDATE OF club_id,tournament_id,status,cashier_paid_at,price_snapshot,buy_in,total_pay,platform_fixed_fee,reference_code
 ON public.tournament_registrations FOR EACH ROW EXECUTE FUNCTION floor_private.capture_finance_receipt_change_v1();
CREATE TRIGGER finance_receipt_refund_change_v1
 AFTER INSERT OR DELETE OR UPDATE OF club_id,tournament_id,registration_id,amount,status
 ON public.cashier_refund_requests FOR EACH ROW EXECUTE FUNCTION floor_private.capture_finance_receipt_change_v1();
ALTER PUBLICATION supabase_realtime ADD TABLE public.finance_receipt_changes_v1;
COMMIT;
