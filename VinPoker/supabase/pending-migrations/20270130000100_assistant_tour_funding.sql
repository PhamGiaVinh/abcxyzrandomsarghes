-- All channels and business days of one ordinary tournament. Read only.
BEGIN;
CREATE FUNCTION public.assistant_tour_funding(p_club uuid,p_day date,p_revision integer,p_tour uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 t public.tournaments%ROWTYPE;
 base jsonb:=jsonb_build_object('club',p_club,'day',p_day,'revision',p_revision,
   'tour',p_tour,'asOf',statement_timestamp(),'state','review');
 closed jsonb; snap jsonb; captured timestamptz; totals jsonb; funded numeric; receipts jsonb;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT x.* INTO STRICT t FROM public.assistant_owner_support_days s
 JOIN public.tournaments x ON x.club_id=s.club_id AND x.id=p_tour AND x.deleted_at IS NULL
 WHERE s.club_id=p_club AND s.business_day=p_day AND s.revision=p_revision
   AND (s.report->>'endExclusive')::timestamptz<=statement_timestamp()
   AND EXISTS(SELECT FROM jsonb_each_text(s.report#>'{registrations,botTours}') b
     WHERE b.value=x.id::text AND (s.report#>'{registrations,bot}') ? b.key)
 FOR SHARE OF x;
 IF t.event_id IS NOT NULL OR t.phase IS NOT NULL THEN RETURN base||'{"state":"event"}'::jsonb; END IF;
 IF t.satellite_payout IS NOT NULL OR t.status='cancelled' OR t.guarantee_amount<0
   OR t.guarantee_amount<>trunc(t.guarantee_amount) OR t.guarantee_amount>9007199254740991 THEN RETURN base; END IF;
 closed:=public.get_tour_revenue_buy_close_v1(p_tour);
 snap:=closed->'snapshot';
 captured:=(closed->>'capturedAt')::timestamptz;
 IF (closed @> '{"status":"final","canExport":true}' AND snap->>'tournamentId'=p_tour::text
   AND (snap->>'registrationClosedAt')::timestamptz=t.registration_closed_at
   AND captured<=clock_timestamp()) IS NOT TRUE THEN RETURN base; END IF;

 WITH rows AS (
   SELECT r.id,r.player_id,r.status,r.buy_in,r.total_pay,r.price_snapshot price,
     f.id IS NOT NULL refunded,m.ids,
     r.club_id=p_club AND r.cashier_paid_at<=captured AND m.ok AND m.paid=r.total_pay AND m.paid>0
       AND ((f.id IS NULL AND r.status IN ('confirmed','pending') AND m.returned IS NULL)
         OR (f.club_id=p_club AND f.tournament_id=p_tour AND f.status='paid'
           AND r.status='cancelled' AND f.amount=r.total_pay AND m.returned=r.total_pay)) ok
   FROM public.tournament_registrations r
   LEFT JOIN public.cashier_refund_requests f ON f.registration_id=r.id
   LEFT JOIN LATERAL (
     SELECT sum(x.applied_amount) FILTER(WHERE x.purpose='buyin') paid,
       sum(x.applied_amount) FILTER(WHERE x.purpose='refund') returned,
       jsonb_agg(x.id ORDER BY x.id) ids,
       bool_and((x.club_id=p_club AND x.tournament_id=p_tour AND x.created_at<=captured
         AND x.satellite_funding_phase IS NULL AND x.applied_amount>0 AND
         ((x.purpose='buyin' AND x.direction='in') OR (x.purpose='refund' AND x.direction='out'
          AND x.refund_id=f.id AND x.amount=x.applied_amount))) IS TRUE) ok
     FROM public.cashier_buyin_movements x WHERE x.registration_id=r.id
   ) m ON true
   WHERE r.tournament_id=p_tour AND (r.cashier_paid_at IS NOT NULL OR r.status='confirmed' OR m.ids IS NOT NULL OR f.id IS NOT NULL)
 ), parsed AS (
   SELECT *,CASE WHEN NOT EXISTS(SELECT FROM unnest(ARRAY['buy_in','rake','service_fee','platform_fee','total_pay']) k
     WHERE jsonb_typeof(price->k) IS DISTINCT FROM 'number') THEN price END p FROM rows
 ), checked AS (
   SELECT *,(p->>'rake')::numeric rake,(p->>'service_fee')::numeric fee,(p->>'platform_fee')::numeric platform FROM parsed
 )
 SELECT jsonb_build_object('paidBuys',count(*) FILTER(WHERE NOT refunded),
   'uniquePlayers',count(DISTINCT player_id) FILTER(WHERE NOT refunded),
   'waitingSeatBuys',count(*) FILTER(WHERE status='pending'),'refundedBuys',count(*) FILTER(WHERE refunded),
   'rake',sum(rake) FILTER(WHERE NOT refunded),'serviceFee',sum(fee) FILTER(WHERE NOT refunded),
   'platformFee',sum(platform) FILTER(WHERE NOT refunded),'collected',sum(total_pay) FILTER(WHERE NOT refunded)),
   sum(buy_in) FILTER(WHERE NOT refunded),
   jsonb_agg(jsonb_build_object('id',id,'refunded',refunded,'movements',ids) ORDER BY id)
 INTO totals,funded,receipts FROM checked
 HAVING count(*)=count(DISTINCT id) AND bool_and((ok AND (refunded OR (
   (p->>'buy_in')::numeric=buy_in AND buy_in>=0 AND buy_in=trunc(buy_in)
   AND (p->>'total_pay')::numeric=total_pay AND least(rake,fee,platform)>=0
   AND rake=trunc(rake) AND fee=trunc(fee) AND platform=trunc(platform)
   AND buy_in+rake+fee+platform=total_pay))) IS TRUE);
 IF funded IS NULL OR (snap @> totals) IS NOT TRUE THEN RETURN base; END IF;
 RETURN base||totals||jsonb_build_object('state','verified','capturedAt',captured,'playerFunded',funded,
   'guarantee',t.guarantee_amount,'subsidy',CASE WHEN t.guarantee_amount IS NOT NULL
     THEN greatest(t.guarantee_amount-funded,0) END,'receipts',receipts);
END $$;
REVOKE ALL ON FUNCTION public.assistant_tour_funding(uuid,date,integer,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_tour_funding(uuid,date,integer,uuid) TO authenticated;
COMMIT;
