-- Requires 4836. Cash sources attach to authoritative PT receipts in the writer transaction.
-- No double posting to cashier buy-in movements, expenses or player balances.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004837')
 OR to_regprocedure('private.payroll_can_v1(uuid,uuid,text)') IS NULL
 OR to_regclass('private.pt_cash_source_v1') IS NOT NULL THEN RAISE EXCEPTION 'pt_cash_catalog'; END IF;
END $$;
CREATE TABLE private.pt_cash_source_v1(
 source text CHECK(source IN ('club_vault','staff_fund')),payment uuid,
 club uuid NOT NULL,recipient uuid NOT NULL,amount bigint NOT NULL CHECK(amount>0),
 payer uuid NOT NULL,paid_at timestamptz NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(source,payment)
);
CREATE TABLE private.pt_cash_match_v1(
 payment uuid PRIMARY KEY,club uuid NOT NULL,reference text NOT NULL,amount bigint NOT NULL CHECK(amount>0),
 actor uuid NOT NULL,matched_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX pt_cash_one_voucher_v1 ON private.pt_cash_match_v1(club,lower(reference));
REVOKE ALL ON private.pt_cash_source_v1,private.pt_cash_match_v1 FROM PUBLIC,anon,authenticated;
ALTER TABLE private.pt_cash_source_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.pt_cash_match_v1 ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION private.pt_cash_capture_v1() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE src text;person uuid;a uuid:=auth.uid();
BEGIN
 IF TG_OP='UPDATE' THEN
  IF (OLD.payment_method='cash' OR NEW.payment_method='cash') AND
   ((NEW.id,NEW.club_id,NEW.amount_vnd,NEW.payment_method,NEW.paid_by,NEW.paid_at)
    IS DISTINCT FROM (OLD.id,OLD.club_id,OLD.amount_vnd,OLD.payment_method,OLD.paid_by,OLD.paid_at)
   OR (to_jsonb(NEW)->TG_ARGV[0]) IS DISTINCT FROM (to_jsonb(OLD)->TG_ARGV[0])
   OR (OLD.voided_at IS NOT NULL AND NEW.voided_at IS DISTINCT FROM OLD.voided_at))
  THEN RAISE EXCEPTION 'pt_cash_receipt_immutable' USING ERRCODE='23514'; END IF;
  RETURN NULL;
 END IF;
 IF NEW.payment_method IS DISTINCT FROM 'cash' THEN
  IF lower(btrim(NEW.payment_method))='cash' THEN RAISE invalid_parameter_value; END IF;
  RETURN NULL;
 END IF;
 IF NEW.voided_at IS NOT NULL OR NEW.paid_by IS DISTINCT FROM a
 OR private.payroll_can_v1(NEW.club_id,a,'pay') IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
 IF TG_TABLE_NAME='dealer_pt_wage_payments' THEN src:='club_vault';person:=NEW.dealer_id;
 ELSIF TG_TABLE_NAME='staff_pt_wage_payments' THEN src:='staff_fund';person:=NEW.staff_id;
 ELSE RAISE insufficient_privilege; END IF;
 INSERT INTO private.pt_cash_source_v1(source,payment,club,recipient,amount,payer,paid_at)
 VALUES(src,NEW.id,NEW.club_id,person,NEW.amount_vnd,a,NEW.paid_at);
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.pt_cash_capture_v1() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER pt_dealer_cash_capture_v1 AFTER INSERT OR UPDATE ON public.dealer_pt_wage_payments
 FOR EACH ROW EXECUTE FUNCTION private.pt_cash_capture_v1('dealer_id');
CREATE TRIGGER pt_staff_cash_capture_v1 AFTER INSERT OR UPDATE ON public.staff_pt_wage_payments
 FOR EACH ROW EXECUTE FUNCTION private.pt_cash_capture_v1('staff_id');

-- Reconciliation is a separate owner attestation against an external vault voucher.
-- It does not pay again, mutate the underlying receipt or authorize a reversal.
CREATE FUNCTION public.pt_cash_match_v1(p_club uuid,p_receipt uuid,p_amount bigint,p_reference text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid();v text:=btrim(p_reference);actual bigint;prior private.pt_cash_match_v1%ROWTYPE;
BEGIN
 IF a IS NULL OR private.payroll_can_v1(p_club,a,'reconcile') IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
 IF p_amount IS NULL OR p_amount<=0 OR coalesce(length(v),0) NOT BETWEEN 1 AND 100 OR v ~ '[[:cntrl:]]' THEN RAISE invalid_parameter_value; END IF;
 SELECT d.amount_vnd INTO actual FROM public.dealer_pt_wage_payments d JOIN private.pt_cash_source_v1 s
  ON s.payment=d.id AND s.club=d.club_id AND s.source='club_vault' AND s.amount=d.amount_vnd
 WHERE d.id=p_receipt AND d.club_id=p_club AND d.payment_method='cash' AND d.voided_at IS NULL FOR UPDATE OF d;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 PERFORM FROM public.clubs WHERE id=p_club AND owner_id=a FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 IF actual IS DISTINCT FROM p_amount THEN RAISE invalid_parameter_value; END IF;
 SELECT * INTO prior FROM private.pt_cash_match_v1 WHERE payment=p_receipt;
 IF FOUND THEN
  IF (prior.club,prior.amount,prior.reference,prior.actor) IS DISTINCT FROM (p_club,actual,v,a) THEN RAISE unique_violation; END IF;
 ELSE
  INSERT INTO private.pt_cash_match_v1(payment,club,reference,amount,actor) VALUES(p_receipt,p_club,v,actual,a);
 END IF;
 RETURN jsonb_build_object('receipt',p_receipt,'club',p_club,'amount',actual,'reference',v,'actor',a);
END $$;

CREATE FUNCTION public.pt_cash_report_v1(p_club uuid,p_from timestamptz,p_to timestamptz)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid();report jsonb;
BEGIN
 IF private.payroll_can_v1(p_club,a,'submit') IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
 IF p_from IS NULL OR p_to IS NULL OR NOT isfinite(p_from) OR NOT isfinite(p_to) OR p_from>=p_to OR p_to-p_from>interval '400 days'
 THEN RAISE invalid_parameter_value; END IF;
 WITH receipts AS (
  SELECT id,amount_vnd,paid_at,voided_at,'club_vault' AS fund FROM public.dealer_pt_wage_payments
   WHERE club_id=p_club AND paid_at>=p_from AND paid_at<p_to AND payment_method='cash'
  UNION ALL
  SELECT id,amount_vnd,paid_at,voided_at,'staff_fund' FROM public.staff_pt_wage_payments
   WHERE club_id=p_club AND paid_at>=p_from AND paid_at<p_to AND payment_method='cash'
 ), basis AS (
  SELECT r.*,s.source,m.reference,m.matched_at,m.actor FROM receipts r
   LEFT JOIN private.pt_cash_source_v1 s ON s.club=p_club AND s.payment=r.id AND s.source=r.fund AND s.amount=r.amount_vnd
   LEFT JOIN private.pt_cash_match_v1 m ON m.payment=s.payment AND m.club=p_club AND s.source='club_vault'
 )
 SELECT jsonb_build_object('club',p_club,'actor',a,'from',p_from,'to',p_to,'canMatch',private.payroll_can_v1(p_club,a,'reconcile'),
 'vault',coalesce(sum(amount_vnd) FILTER(WHERE source='club_vault' AND voided_at IS NULL),0),
 'separate',coalesce(sum(amount_vnd) FILTER(WHERE source='staff_fund' AND voided_at IS NULL),0),
 'matched',coalesce(sum(amount_vnd) FILTER(WHERE reference IS NOT NULL AND voided_at IS NULL),0),
 'outstanding',coalesce(sum(amount_vnd) FILTER(WHERE source='club_vault' AND voided_at IS NULL AND reference IS NULL),0),
 'unclassified',count(*) FILTER(WHERE source IS NULL AND voided_at IS NULL),
 'legacy',coalesce(jsonb_agg(jsonb_build_object('id',id,'amount',amount_vnd,'paidAt',paid_at) ORDER BY paid_at DESC,id)
   FILTER(WHERE source IS NULL AND voided_at IS NULL),'[]'),
 'pending',coalesce(jsonb_agg(jsonb_build_object('id',id,'amount',amount_vnd,'paidAt',paid_at) ORDER BY paid_at DESC,id)
   FILTER(WHERE source='club_vault' AND voided_at IS NULL AND reference IS NULL),'[]'),
 'vouchers',coalesce(jsonb_agg(jsonb_build_object('id',id,'amount',amount_vnd,'reference',reference,'matchedAt',matched_at,
    'actor',actor,'voided',voided_at IS NOT NULL) ORDER BY matched_at DESC,id) FILTER(WHERE reference IS NOT NULL),'[]'))
 INTO report FROM basis;
 RETURN report;
END $$;
REVOKE ALL ON FUNCTION public.pt_cash_report_v1(uuid,timestamptz,timestamptz),public.pt_cash_match_v1(uuid,uuid,bigint,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.pt_cash_report_v1(uuid,timestamptz,timestamptz),public.pt_cash_match_v1(uuid,uuid,bigint,text) TO authenticated;
COMMIT;
