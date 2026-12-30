BEGIN;
CREATE OR REPLACE FUNCTION public.assistant_bot_fees(p_club uuid,p_day date,p_revision integer,p_tour uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE sources jsonb; result jsonb; period_start timestamptz; cutoff timestamptz;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT report#>'{registrations,botTours}', (report->>'start')::timestamptz,
   (report->>'endExclusive')::timestamptz INTO STRICT sources,period_start,cutoff
 FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=p_day AND revision=p_revision;
 WITH cohort AS (
   SELECT key::uuid AS id FROM jsonb_each_text(sources) WHERE value=p_tour::text
 ), receipts AS (
   SELECT c.id,r.status,r.total_pay,r.buy_in,r.cashier_paid_at,r.price_snapshot AS price,
     f.id AS refund,f.status AS refund_state,f.amount AS refund_amount,
     origin.confirmation,m.paid,m.returned,m.ids,m.consistent
   FROM cohort c
   LEFT JOIN public.tournaments t ON t.id=p_tour AND t.club_id=p_club
   LEFT JOIN public.tournament_registrations r ON r.id=c.id AND r.tournament_id=t.id AND r.club_id=p_club
   -- Only the confirmation that created this exact Cashier registration qualifies.
   -- A later unlink must not erase the history of an authorized confirmation.
   LEFT JOIN LATERAL (
     SELECT jsonb_build_object('at',q.confirmed_at,'kind',
       CASE WHEN r.source_entry_id IS NULL THEN 'initial' ELSE 'reentry' END) AS confirmation
     FROM public.assistant_registration_quotes q
     JOIN public.assistant_links l ON l.id=q.binding AND l.club_id=p_club AND l.actor=r.player_id
     WHERE q.registration_id=r.id AND q.tournament_id=t.id
       AND l.confirmed_at<=q.confirmed_at AND (l.revoked_at IS NULL OR l.revoked_at>q.confirmed_at)
       AND q.confirmed_at>=r.committed_at AND q.confirmed_at<q.expires_at
       AND q.confirmed_at<cutoff AND r.committed_at>=period_start
       AND q.terms->'price'=r.price_snapshot
       AND ((r.source_entry_id IS NULL AND q.terms#>>'{price,reentry}' IS NULL)
         OR (q.terms#>>'{price,reentry}'='true'
           AND q.terms#>>'{price,source_entry_id}'=r.source_entry_id::text))
   ) origin ON true
   LEFT JOIN public.cashier_refund_requests f ON f.registration_id=r.id
   LEFT JOIN LATERAL (
     SELECT sum(x.applied_amount) FILTER(WHERE x.purpose='buyin') AS paid,
       sum(x.applied_amount) FILTER(WHERE x.purpose='refund') AS returned,
       jsonb_agg(x.id ORDER BY x.id) FILTER(WHERE x.club_id=p_club AND x.tournament_id=p_tour) AS ids,
       bool_and((x.club_id=p_club AND x.tournament_id=p_tour AND
         (x.purpose='buyin' OR (x.purpose='refund' AND x.refund_id=f.id AND x.amount=x.applied_amount))) IS TRUE) AS consistent
     FROM public.cashier_buyin_movements x WHERE x.registration_id=r.id
   ) m ON true
   WHERE f.id IS NULL OR (f.club_id=p_club AND f.tournament_id=p_tour)
 ), prices AS (
   SELECT *, CASE WHEN NOT EXISTS (
     SELECT FROM unnest(ARRAY['buy_in','rake','service_fee','platform_fee','total_pay']) k
     WHERE jsonb_typeof(price->k) IS DISTINCT FROM 'number'
   ) THEN price END AS valid_price FROM receipts
 ), parsed AS (
   SELECT *,(valid_price->>'rake')::numeric AS rake,(valid_price->>'service_fee')::numeric AS fee,
     (valid_price->>'platform_fee')::numeric AS platform FROM prices
 ), classified AS (
   SELECT *,CASE
     WHEN consistent AND paid=total_pay AND paid>0 AND refund_state='paid' AND status='cancelled'
       AND returned=total_pay AND refund_amount=total_pay THEN 'refunded'
     WHEN confirmation IS NOT NULL AND consistent AND paid=total_pay AND paid>0 AND refund IS NULL AND returned IS NULL
       AND cashier_paid_at IS NOT NULL AND status IN ('pending','confirmed')
       AND (valid_price->>'buy_in')::numeric=buy_in AND buy_in>=0
       AND (valid_price->>'total_pay')::numeric=total_pay
       AND least(rake,fee,platform)>=0 AND rake=trunc(rake) AND fee=trunc(fee) AND platform=trunc(platform)
       AND buy_in+rake+fee+platform=total_pay THEN 'verified'
     ELSE 'review' END AS state FROM parsed
 )
 SELECT jsonb_build_object('tour',p_tour,'revision',p_revision,'asOf',statement_timestamp(),
   'rake',sum(rake) FILTER(WHERE state='verified'),'serviceFee',sum(fee) FILTER(WHERE state='verified'),
   'orders',jsonb_agg(jsonb_build_object('id',id,'state',state,'confirmation',confirmation,
     'rake',CASE WHEN state='verified' THEN rake END,
     'serviceFee',CASE WHEN state='verified' THEN fee END,
     'movements',coalesce(ids,'[]'::jsonb)) ORDER BY id))
 INTO result FROM classified HAVING count(*)>0 AND count(*)=(SELECT count(*) FROM cohort);
 IF result IS NULL THEN RAISE no_data_found; END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.assistant_bot_fees(uuid,date,integer,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_bot_fees(uuid,date,integer,uuid) TO authenticated;
COMMIT;
