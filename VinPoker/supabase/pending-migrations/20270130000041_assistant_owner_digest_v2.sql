-- Explicit per-club gate. No new schedule, retrospective generation or V1 change.
BEGIN;
ALTER TABLE public.assistant_daily_optins ADD COLUMN digest_v2_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.assistant_owner_support_days ADD COLUMN digest_v2 jsonb;

-- Executed in the same statement as CRM capture. Only frozen Cashier splits
-- with matching receipts are usable. Unverified payout and payroll stay null.
CREATE FUNCTION public.assistant_digest_metrics_v2(p_club uuid,lo timestamptz,hi timestamptz)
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
 ), fees AS (
   SELECT count(DISTINCT player_id) AS players,sum(rake) AS rake,sum(fee) AS fee,
     count(*) FILTER(WHERE (
       cashier_paid_at IS NOT NULL AND total_pay>0 AND price IS NOT NULL
       AND (price->>'buy_in')::numeric=buy_in AND (price->>'total_pay')::numeric=total_pay
       AND least(buy_in,rake,fee,platform)>=0 AND rake=trunc(rake) AND fee=trunc(fee) AND platform=trunc(platform)
       AND buy_in+rake+fee+platform=total_pay
       AND NOT EXISTS(SELECT FROM public.cashier_refund_requests f WHERE f.registration_id=r.id)
       AND (SELECT bool_and((m.purpose='buyin' AND m.club_id=p_club AND m.tournament_id=r.tournament_id) IS TRUE)
                   AND sum(m.applied_amount)=r.total_pay FROM public.cashier_buyin_movements m WHERE m.registration_id=r.id)
     ) IS NOT TRUE) AS missing
   FROM split r
 ), entries AS (
   SELECT count(*) AS n,count(DISTINCT e.player_id) FILTER(WHERE e.checked_in_at IS NOT NULL
     OR e.seated_at IS NOT NULL OR e.status IN ('seated','busted','finished','bagged')) AS present
   FROM regs r JOIN public.tournament_entries e ON e.registration_id=r.id
     AND e.player_id=r.player_id AND e.tournament_id=r.tournament_id WHERE e.status<>'cancelled'
 ), people AS (
   SELECT 'staff',s.id FROM public.staff s JOIN public.staff_attendance a ON a.staff_id=s.id
   WHERE s.club_id=p_club AND s.deleted_at IS NULL AND a.check_in_time<hi AND coalesce(a.check_out_time,hi)>lo
   UNION
   SELECT 'dealer',d.id FROM public.dealers d JOIN public.dealer_attendance a ON a.dealer_id=d.id
   WHERE d.club_id=p_club AND a.status NOT IN ('absent','scheduled')
     AND a.check_in_time<hi AND coalesce(a.check_out_time,hi)>lo
 ), food AS (
   SELECT CASE WHEN EXISTS(SELECT FROM public.fnb_settings WHERE club_id=p_club AND fnb_in_club_net)
     THEN coalesce(sum(o.subtotal_vnd) FILTER(WHERE o.paid_at>=lo AND o.paid_at<hi),0)
       -coalesce(sum(o.subtotal_vnd) FILTER(WHERE o.status='cancelled' AND o.cancelled_at>=lo AND o.cancelled_at<hi),0)
     END AS net FROM public.fnb_orders o
   WHERE o.club_id=p_club AND NOT o.is_comp AND o.paid_at IS NOT NULL
     AND ((o.paid_at>=lo AND o.paid_at<hi) OR (o.cancelled_at>=lo AND o.cancelled_at<hi))
 )
 SELECT jsonb_object_agg(k,jsonb_build_object('value',v,'state',CASE WHEN v IS NULL THEN 'UNAVAILABLE' ELSE 'AVAILABLE' END))
 FROM fees,entries,food,LATERAL (VALUES
   ('registered_players',players),('attendance_players',present),('entries_count',n),
   ('staff_count',(SELECT count(*) FROM people)),
   ('rake_paid_vnd',CASE WHEN missing=0 THEN coalesce(rake,0)::bigint END),
   ('service_fee_paid_vnd',CASE WHEN missing=0 THEN coalesce(fee,0)::bigint END),
   ('fnb_net_revenue_vnd',net),('payout_outstanding_vnd',NULL::bigint),
   ('dealer_payroll_outstanding_vnd',NULL::bigint)
 ) m(k,v);
$$;
REVOKE ALL ON FUNCTION public.assistant_digest_metrics_v2(uuid,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_capture_owner_digest_v2() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE zone text; lo timestamptz; hi timestamptz; m jsonb; payload jsonb; h text;
 at_read timestamptz:=statement_timestamp(); calc text:='owner-daily-digest-v2.0.0';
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
 payload:=jsonb_build_object('business_date',NEW.business_day,'calculation_version',calc,
   'effective_timezone',zone,'window_start_utc',lo,'window_end_utc',hi,'freshness_state','PARTIAL',
   'money_state','PROVISIONAL','metrics',m,'warning_codes',warnings,'action_codes',actions);
 -- Ordered canonical vector shared with automation-platform/src/lib/digest-snapshot-vector.js.
 SELECT encode(sha256(convert_to(concat_ws('|','OWNER_DAILY_DIGEST_V2',NEW.business_day::text,calc,zone,
   extract(epoch FROM lo)::bigint,extract(epoch FROM hi)::bigint,'PARTIAL','PROVISIONAL',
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
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_capture_owner_digest_v2() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_owner_digest_v2 BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_capture_owner_digest_v2();

CREATE FUNCTION public.assistant_owner_digest_v2(p_club_id uuid,p_business_date date,p_revision integer DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT EXISTS(SELECT FROM public.clubs c WHERE c.id=p_club_id AND c.owner_id=auth.uid() AND c.status='approved')
 THEN RAISE insufficient_privilege; END IF;
 RETURN (SELECT d.digest_v2 FROM public.assistant_owner_support_days d
   JOIN public.assistant_daily_optins o ON o.club_id=d.club_id AND o.owner_id=auth.uid() AND o.digest_v2_enabled
   WHERE d.club_id=p_club_id AND d.business_day=p_business_date AND (p_revision IS NULL OR d.revision=p_revision)
   ORDER BY d.revision DESC LIMIT 1);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_digest_v2(uuid,date,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_digest_v2(uuid,date,integer) TO authenticated;
COMMIT;
