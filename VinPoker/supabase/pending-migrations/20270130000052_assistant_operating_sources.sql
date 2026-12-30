BEGIN;
-- Keep frozen evidence on rollback. Do not reconstruct older days from the live ledger.
ALTER TABLE public.assistant_owner_support_days ADD COLUMN IF NOT EXISTS operating_sources jsonb;
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_attribute WHERE attrelid='public.assistant_owner_support_days'::regclass
   AND attname='operating_sources' AND atttypid='jsonb'::regtype AND NOT attnotnull AND NOT atthasdef AND NOT attisdropped)
 THEN RAISE EXCEPTION 'unexpected operating_sources definition'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.assistant_digest_operating_projection(p_club uuid,lo timestamptz,hi timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 WITH regs AS (
   SELECT r.id,r.tournament_id,r.player_id,r.buy_in,r.total_pay,r.cashier_paid_at,
     CASE WHEN NOT EXISTS (
       SELECT FROM unnest(ARRAY['buy_in','rake','service_fee','platform_fee','total_pay']) k
       WHERE jsonb_typeof(r.price_snapshot->k) IS DISTINCT FROM 'number'
     ) THEN r.price_snapshot END AS price
   FROM public.tournaments t JOIN public.tournament_registrations r ON r.tournament_id=t.id
   WHERE t.club_id=p_club AND r.club_id=p_club AND t.deleted_at IS NULL
     AND t.start_time>=lo AND t.start_time<hi AND r.status='confirmed'
 ), split AS (
   SELECT r.*,(price->>'rake')::numeric AS rake,(price->>'service_fee')::numeric AS fee,
     (price->>'platform_fee')::numeric AS platform
   FROM regs r
 ), payments AS (
   SELECT r.id,bool_and((m.purpose='buyin' AND m.direction='in' AND m.club_id=p_club
     AND m.tournament_id=r.tournament_id) IS TRUE) AND sum(m.applied_amount)=r.total_pay AS matches,
     jsonb_agg(m.id ORDER BY m.id) AS receipts
   FROM regs r JOIN public.cashier_buyin_movements m ON m.registration_id=r.id GROUP BY r.id,r.total_pay
 ), fees AS (
   SELECT count(DISTINCT player_id) AS players,sum(rake) AS rake,sum(fee) AS fee,
     count(*) FILTER(WHERE (
       cashier_paid_at IS NOT NULL AND total_pay>0 AND price IS NOT NULL
       AND (price->>'buy_in')::numeric=buy_in AND (price->>'total_pay')::numeric=total_pay
       AND least(buy_in,rake,fee,platform)>=0 AND rake=trunc(rake) AND fee=trunc(fee) AND platform=trunc(platform)
       AND buy_in+rake+fee+platform=total_pay
       AND NOT EXISTS(SELECT FROM public.cashier_refund_requests f WHERE f.registration_id=r.id)
       AND pay.matches
     ) IS NOT TRUE) AS missing
   FROM split r LEFT JOIN payments pay ON pay.id=r.id
 ), entries AS (
   SELECT r.id AS reg,e.id,e.player_id,(e.checked_in_at IS NOT NULL
     OR e.seated_at IS NOT NULL OR e.status IN ('seated','busted','finished','bagged')) AS present
   FROM regs r JOIN public.tournament_entries e ON e.registration_id=r.id
     AND e.player_id=r.player_id AND e.tournament_id=r.tournament_id WHERE e.status<>'cancelled'
 ), groups_by_guest AS (
   SELECT r.player_id,jsonb_agg(jsonb_build_object('id',r.id,'tour',r.tournament_id,
     'entries',coalesce(e.rows,'[]'::jsonb),
     'fees',CASE WHEN f.missing=0 THEN jsonb_build_object('rake',r.rake,'service',r.fee,'receipts',p.receipts) END)
     ORDER BY r.id) AS rows
   FROM split r CROSS JOIN fees f LEFT JOIN payments p ON p.id=r.id
   LEFT JOIN (SELECT reg,jsonb_agg(jsonb_build_object('id',id,'present',present) ORDER BY id) AS rows
     FROM entries GROUP BY reg) e ON e.reg=r.id GROUP BY r.player_id
 ), shifts AS (
   SELECT 'staff' AS role,s.id,a.id AS shift FROM public.staff s JOIN public.staff_attendance a ON a.staff_id=s.id
   WHERE s.club_id=p_club AND s.deleted_at IS NULL AND a.check_in_time<hi AND coalesce(a.check_out_time,hi)>lo
   UNION ALL
   SELECT 'dealer',d.id,a.id FROM public.dealers d JOIN public.dealer_attendance a ON a.dealer_id=d.id
   WHERE d.club_id=p_club AND a.status NOT IN ('absent','scheduled')
     AND a.check_in_time<hi AND coalesce(a.check_out_time,hi)>lo
 ), people AS (
   SELECT role,id,jsonb_agg(shift ORDER BY shift) AS shifts FROM shifts GROUP BY role,id
 ), orders AS (
   SELECT o.id,CASE WHEN o.paid_at>=lo AND o.paid_at<hi THEN o.subtotal_vnd ELSE 0 END AS paid,
     CASE WHEN o.status='cancelled' AND o.cancelled_at>=lo AND o.cancelled_at<hi THEN o.subtotal_vnd ELSE 0 END AS cancelled
   FROM public.fnb_orders o
   WHERE o.club_id=p_club AND NOT o.is_comp AND o.paid_at IS NOT NULL
     AND ((o.paid_at>=lo AND o.paid_at<hi) OR (o.status='cancelled' AND o.cancelled_at>=lo AND o.cancelled_at<hi))
 ), food AS (
   SELECT CASE WHEN EXISTS(SELECT FROM public.fnb_settings WHERE club_id=p_club AND fnb_in_club_net)
     THEN coalesce(sum(paid-cancelled),0) END AS net FROM orders
 ), metrics AS (
 SELECT jsonb_object_agg(k,jsonb_build_object('value',v,'state',CASE WHEN v IS NULL THEN 'UNAVAILABLE' ELSE 'AVAILABLE' END)) AS payload
 FROM fees,food,LATERAL (VALUES
   ('registered_players',players),('attendance_players',(SELECT count(DISTINCT player_id) FROM entries WHERE present)),('entries_count',(SELECT count(*) FROM entries)),
   ('staff_count',(SELECT count(*) FROM people)),
   ('rake_paid_vnd',CASE WHEN missing=0 THEN coalesce(rake,0)::bigint END),
   ('service_fee_paid_vnd',CASE WHEN missing=0 THEN coalesce(fee,0)::bigint END),
   ('fnb_net_revenue_vnd',net),('payout_outstanding_vnd',NULL::bigint),
   ('dealer_payroll_outstanding_vnd',NULL::bigint)
 ) m(k,v)
 )
 SELECT jsonb_build_object('metrics',metrics.payload,'sources',jsonb_build_object(
   'guests',coalesce((SELECT jsonb_agg(rows ORDER BY rows#>>'{0,id}') FROM groups_by_guest),'[]'::jsonb),
   'staff',coalesce((SELECT jsonb_agg(jsonb_build_object('role',role,'shifts',shifts)
     ORDER BY role,shifts->>0) FROM people),'[]'::jsonb),
   'food',CASE WHEN food.net IS NOT NULL THEN coalesce((SELECT jsonb_agg(to_jsonb(o) ORDER BY o.id) FROM orders o),'[]'::jsonb) END
 )) FROM metrics,food;
$$;
REVOKE ALL ON FUNCTION public.assistant_digest_operating_projection(uuid,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated,service_role;


CREATE OR REPLACE FUNCTION public.assistant_digest_metrics_v2(p_club uuid,lo timestamptz,hi timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT public.assistant_digest_operating_projection(p_club,lo,hi)->'metrics'
$$;
REVOKE ALL ON FUNCTION public.assistant_digest_metrics_v2(uuid,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.assistant_capture_owner_digest_v2() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE operating jsonb; payroll jsonb; detail jsonb; due bigint; zone text; lo timestamptz; hi timestamptz; m jsonb; payload jsonb; h text;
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
 operating:=public.assistant_digest_operating_projection(NEW.club_id,lo,hi);
 m:=operating->'metrics';
 payroll:=public.assistant_digest_payroll_sources(NEW.club_id);
 due:=(payroll->>'total')::bigint;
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
 NEW.operating_sources:=(operating->'sources')||jsonb_build_object('artifact',NEW.digest_v2->'artifact_id');
 NEW.payroll_sources:=payroll||jsonb_build_object('artifact',NEW.digest_v2->'artifact_id');
 NEW.payout_sources:=detail||jsonb_build_object('artifact',NEW.digest_v2->'artifact_id');
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_capture_owner_digest_v2() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_owner_operating_sources(p_club_id uuid,p_business_date date,p_revision integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE artifact jsonb;
BEGIN
 artifact:=public.assistant_owner_digest_v2(p_club_id,p_business_date,p_revision);
 IF artifact IS NULL OR p_revision IS NULL THEN RETURN NULL; END IF;
 RETURN (SELECT d.operating_sources FROM public.assistant_owner_support_days d
   WHERE d.club_id=p_club_id AND d.business_day=p_business_date AND d.revision=p_revision
     AND d.operating_sources->'artifact'=artifact->'artifact_id');
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_operating_sources(uuid,date,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_operating_sources(uuid,date,integer) TO authenticated;
COMMIT;
