-- Read-only evidence for future snapshots. Never recompute or rewrite payroll or stored reports.
BEGIN;
DO $$ BEGIN
 IF (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
     FROM pg_proc WHERE oid='public.assistant_digest_payroll_sources(uuid)'::regprocedure)
     IS DISTINCT FROM '610cbd00bc58ca67868b921dd1ec3e0d92c636a9a3936eba2be43484ccd07ae8'
 THEN RAISE EXCEPTION 'payroll evidence reader drift'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.assistant_digest_payroll_sources(p_club uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 WITH periods AS (
   SELECT p.id,p.period_start,p.period_end,p.status,p.paid_at,p.reconciled_at,p.locked_at,p.payment_prepared_at,
     p.paid_by,p.reconciled_by,r.paid_by AS receipt_payer,r.reconciled_by AS receipt_reviewer,
     nullif(btrim(r.payment_ref),'') IS NOT NULL AS has_reference,
     r.id AS receipt,r.club_id AS receipt_club,r.status AS receipt_state,
     r.paid_at AS receipt_paid,r.reconciled_at AS receipt_reconciled,r.total_net_vnd,r.dealer_count,
     a.n,a.net,a.consistent
   FROM public.payroll_periods p
   LEFT JOIN public.payment_records r ON r.period_id=p.id
   CROSS JOIN LATERAL (
     SELECT count(*) AS n,sum(d.net_pay_vnd) AS net,
       count(*)=count(DISTINCT d.dealer_id) AND bool_and((d.club_id=p.club_id AND
         d.net_pay_vnd>=0 AND d.paid_at IS NULL AND d.status='pending' AND EXISTS(
           SELECT FROM public.dealers dealer WHERE dealer.id=d.dealer_id AND dealer.club_id=p.club_id
         )) IS TRUE) AS consistent
     FROM public.dealer_payroll d WHERE d.period_id=p.id AND d.status IS DISTINCT FROM 'excluded'
   ) a
   WHERE p.club_id=p_club AND (p.status IS NULL OR p.status NOT IN ('draft','rejected') OR r.id IS NOT NULL)
 ), checked AS (
   SELECT id,period_start,period_end,status,receipt,CASE
     WHEN status IN ('paid','reconciled') AND receipt_club=p_club AND paid_at IS NOT NULL
       AND receipt_state=status AND receipt_paid=paid_at AND receipt_payer=paid_by AND has_reference
       AND locked_at IS NOT NULL AND payment_prepared_at IS NOT NULL
       AND n>0 AND consistent AND dealer_count=n AND total_net_vnd=net
       AND ((status='paid' AND reconciled_at IS NULL AND receipt_reconciled IS NULL
              AND reconciled_by IS NULL AND receipt_reviewer IS NULL)
         OR (status='reconciled' AND receipt_reconciled=reconciled_at
              AND receipt_reviewer=reconciled_by AND reconciled_by<>paid_by)) THEN 0
     WHEN status IN ('submitted','approved','locked','payment_prepared') AND n>0 AND consistent
       AND paid_at IS NULL AND reconciled_at IS NULL
       AND (status NOT IN ('locked','payment_prepared') OR locked_at IS NOT NULL)
       AND ((status<>'payment_prepared' AND receipt IS NULL AND payment_prepared_at IS NULL)
         OR (status='payment_prepared' AND payment_prepared_at IS NOT NULL AND receipt_club=p_club
           AND receipt_state='prepared' AND receipt_paid IS NULL AND receipt_reconciled IS NULL
           AND dealer_count=n AND total_net_vnd=net)) THEN net
     END AS due FROM periods
 )
 SELECT CASE WHEN count(*)=count(due) AND count(*)=count(DISTINCT id)
   AND bool_and(period_start<=period_end AND isfinite(period_start) AND isfinite(period_end))
   AND sum(due) BETWEEN 0 AND 1000000000000 THEN jsonb_build_object('total',sum(due)::bigint,
     'rows',jsonb_agg(jsonb_build_object('id',id,'from',period_start,'to',period_end,
       'status',status,'due',due::bigint,'receipt',receipt) ORDER BY period_start DESC,id))
   END FROM checked;
$$;
REVOKE ALL ON FUNCTION public.assistant_digest_payroll_sources(uuid) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
