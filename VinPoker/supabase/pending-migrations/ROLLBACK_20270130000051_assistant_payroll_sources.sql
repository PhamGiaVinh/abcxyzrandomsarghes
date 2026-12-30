BEGIN;
DROP FUNCTION public.assistant_owner_payroll_sources(uuid,date,integer);
CREATE OR REPLACE FUNCTION public.assistant_capture_owner_digest_v2() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE detail jsonb; due bigint; zone text; lo timestamptz; hi timestamptz; m jsonb; payload jsonb; h text;
 at_read timestamptz:=statement_timestamp(); calc text:='owner-daily-digest-v2.3.0';
 freshness text:='PARTIAL';
 warnings text[]:=ARRAY['PAYROLL_AMOUNT_UNAVAILABLE']; actions text[]:=ARRAY['REVIEW_PAYROLL_DATA'];
BEGIN
 IF NOT EXISTS(SELECT FROM public.assistant_daily_optins o JOIN public.clubs c
   ON c.id=o.club_id AND c.owner_id=o.owner_id AND c.status='approved'
   WHERE o.club_id=NEW.club_id AND o.digest_v2_enabled) THEN RETURN NEW; END IF;
 zone:=NEW.report->>'timezone';
 lo:=(NEW.business_day+time '06:00') AT TIME ZONE zone;
 hi:=(NEW.business_day+1+time '06:00') AT TIME ZONE zone;
 IF zone IS NULL OR (NEW.report->>'start')::timestamptz IS DISTINCT FROM lo
   OR (NEW.report->>'endExclusive')::timestamptz IS DISTINCT FROM hi
   OR (NEW.report->>'generatedAt')::timestamptz IS DISTINCT FROM at_read
   OR at_read < ((NEW.business_day+1+time '07:00') AT TIME ZONE zone) THEN RETURN NEW; END IF;
 m:=public.assistant_digest_metrics_v2(NEW.club_id,lo,hi);
 due:=public.assistant_digest_dealer_due(NEW.club_id);
 IF due IS NOT NULL THEN
   m:=jsonb_set(m,'{dealer_payroll_outstanding_vnd}',jsonb_build_object('state','AVAILABLE','value',due));
   warnings:=array_remove(warnings,'PAYROLL_AMOUNT_UNAVAILABLE');
   actions:=array_remove(actions,'REVIEW_PAYROLL_DATA');
 END IF;
 detail:=public.assistant_digest_payout_sources(NEW.club_id);
 due:=(detail->>'total')::bigint;
 IF due IS NOT NULL THEN
   m:=jsonb_set(m,'{payout_outstanding_vnd}',jsonb_build_object('state','AVAILABLE','value',due));
   IF due>0 THEN
     warnings:=array_append(warnings,'PAYOUT_OUTSTANDING');
     actions:=array_append(actions,'REVIEW_PAYOUT_OUTSTANDING');
   END IF;
 END IF;
 IF m#>>'{rake_paid_vnd,state}'='UNAVAILABLE' THEN
   warnings:=array_append(warnings,'REGISTRATION_FEE_SPLIT_UNAVAILABLE');
   actions:=array_append(actions,'REVIEW_LEGACY_REGISTRATIONS');
 END IF;
 IF m#>>'{fnb_net_revenue_vnd,state}'='UNAVAILABLE' THEN
   warnings:=array_append(warnings,'FNB_SOURCE_UNAVAILABLE');
   actions:=array_append(actions,'REVIEW_FNB_CONFIGURATION');
 END IF;
 IF (m#>>'{registered_players,value}')::int>(m#>>'{attendance_players,value}')::int THEN
   warnings:=array_append(warnings,'ATTENDANCE_BELOW_REGISTRATION');
   actions:=array_append(actions,'REVIEW_ATTENDANCE_GAP');
 END IF;
 -- A zero or a signed refund is a value. Only complete, available metrics
 -- qualify. This does not finalize money or remove outstanding actions.
 IF (SELECT count(*)=9 AND bool_and((value->>'state'='AVAILABLE'
       AND jsonb_typeof(value->'value')='number') IS TRUE) FROM jsonb_each(m))
 THEN freshness:='FRESH'; END IF;
 payload:=jsonb_build_object('business_date',NEW.business_day,'calculation_version',calc,
   'effective_timezone',zone,'window_start_utc',lo,'window_end_utc',hi,'freshness_state',freshness,
   'money_state','PROVISIONAL','metrics',m,'warning_codes',warnings,'action_codes',actions);
 -- Ordered canonical vector shared with automation-platform/src/lib/digest-snapshot-vector.js.
 SELECT encode(sha256(convert_to(concat_ws('|','OWNER_DAILY_DIGEST_V2',NEW.business_day::text,calc,zone,
   extract(epoch FROM lo)::bigint,extract(epoch FROM hi)::bigint,freshness,'PROVISIONAL',
   string_agg(coalesce(m->k->>'value','null')||'|'||(m->k->>'state'),'|' ORDER BY ord),
   array_to_string(warnings,','),array_to_string(actions,',')),'UTF8')),'hex') INTO h
 FROM unnest(ARRAY['registered_players','attendance_players','entries_count','staff_count','rake_paid_vnd',
   'service_fee_paid_vnd','fnb_net_revenue_vnd','payout_outstanding_vnd','dealer_payroll_outstanding_vnd'])
 WITH ORDINALITY AS keys(k,ord);
 NEW.digest_v2:=jsonb_build_object('artifact_id',gen_random_uuid(),'club_id',NEW.club_id,
   'artifact_type','OWNER_DAILY_DIGEST','schema_version',2,'snapshot_version',NEW.revision,
   'calculation_version',calc,'privacy_class','NO_PII','sensitivity','CLUB_CONFIDENTIAL',
   'generation_mode','DETERMINISTIC','approval_status','NOT_REQUIRED','source_data_hash',h,
   'input_hash',h,'output_hash',h,'content_sha256',h,'source_as_of',at_read,'generated_at',at_read,
   'expires_at',at_read+interval '24 hours','content_payload',payload);
 NEW.payout_sources:=detail||jsonb_build_object('artifact',NEW.digest_v2->'artifact_id');
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_capture_owner_digest_v2() FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.assistant_digest_dealer_due(p_club uuid)
RETURNS bigint LANGUAGE sql STABLE SET search_path='' AS $$
 WITH periods AS (
   SELECT p.id,p.status,p.paid_at,p.reconciled_at,p.locked_at,p.payment_prepared_at,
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
   SELECT id,CASE
     WHEN status IN ('paid','reconciled') AND receipt_club=p_club AND paid_at IS NOT NULL
       AND receipt_paid IS NOT NULL AND receipt_state=status
       AND (status='paid' OR (reconciled_at IS NOT NULL AND receipt_reconciled IS NOT NULL)) THEN 0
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
   AND sum(due) BETWEEN 0 AND 1000000000000 THEN sum(due)::bigint END FROM checked;
$$;
REVOKE ALL ON FUNCTION public.assistant_digest_dealer_due(uuid) FROM PUBLIC,anon,authenticated,service_role;
DROP FUNCTION public.assistant_digest_payroll_sources(uuid);
COMMIT;
