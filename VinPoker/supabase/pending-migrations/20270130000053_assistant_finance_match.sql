BEGIN;
CREATE OR REPLACE FUNCTION public.assistant_digest_operating_projection(p_club uuid,lo timestamptz,hi timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 WITH regs AS (
   SELECT r.id,r.tournament_id,r.player_id,r.buy_in,r.total_pay,r.cashier_paid_at,r.committed_at,r.source_entry_id,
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
 ), origins AS (
   -- Like the Finance summary, use the tournament start, not the day the guest booked.
   -- Registration identity is checked against the quote at confirmation time.
   SELECT r.id,r.tournament_id,r.rake,r.fee,q.n,q.verified
   FROM split r CROSS JOIN LATERAL (
     SELECT count(*) AS n, count(*) FILTER(WHERE l.club_id=p_club AND l.actor=r.player_id
       AND q.tournament_id=r.tournament_id AND l.confirmed_at<=q.confirmed_at
       AND (l.revoked_at IS NULL OR l.revoked_at>q.confirmed_at)
       AND q.confirmed_at>=r.committed_at AND q.confirmed_at<q.expires_at
       AND q.confirmed_at<=statement_timestamp() AND q.terms->'price'=r.price
       AND ((r.source_entry_id IS NULL AND q.terms#>>'{price,reentry}' IS NULL)
         OR (q.terms#>>'{price,reentry}'='true' AND q.terms#>>'{price,source_entry_id}'=r.source_entry_id::text))
     ) AS verified
     FROM public.assistant_registration_quotes q LEFT JOIN public.assistant_links l ON l.id=q.binding
     WHERE q.registration_id=r.id
   ) q
 ), per_tour AS (
   SELECT tournament_id,count(*) AS buys,sum(rake) AS rake,sum(fee) AS service,
     count(*) FILTER(WHERE n>0 AND (n<>1 OR verified<>1)) AS review,
     jsonb_build_object('ids',coalesce(jsonb_agg(id ORDER BY id) FILTER(WHERE verified=1),'[]'::jsonb),
       'rake',coalesce(sum(rake) FILTER(WHERE verified=1),0),
       'service',coalesce(sum(fee) FILTER(WHERE verified=1),0)) AS bot
   FROM origins GROUP BY tournament_id
 ), finance AS (
   SELECT t.id AS tour,x."paidBuys" AS buys,x."waitingSeatBuys" AS waiting,x."refundedBuys" AS refunds,
     x."unavailableBuys" AS unavailable,x.rake,x."serviceFee" AS service,coalesce(p.review,0) AS "originReview",
     CASE WHEN f.missing=0 AND x."unavailableBuys"=0 AND x."waitingSeatBuys"=0
       AND p.review=0 AND p.buys=x."paidBuys" AND p.rake=x.rake AND p.service=x."serviceFee" THEN p.bot END AS bot
   FROM jsonb_to_recordset(floor_private.tour_revenue_live_source_v1(p_club)->'tours') x(
     "tournamentId" uuid,"paidBuys" bigint,"waitingSeatBuys" bigint,"refundedBuys" bigint,
     "unavailableBuys" bigint,rake numeric,"serviceFee" numeric)
   JOIN public.tournaments t ON t.id=x."tournamentId" AND t.club_id=p_club
   LEFT JOIN per_tour p ON p.tournament_id=t.id CROSS JOIN fees f
   WHERE t.start_time>=lo AND t.start_time<hi AND t.deleted_at IS NULL
     AND (p.buys>0 OR x."paidBuys">0 OR x."refundedBuys">0)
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
   'finance',coalesce((SELECT jsonb_agg(to_jsonb(f) ORDER BY tour) FROM finance f),'[]'::jsonb),
   'guests',coalesce((SELECT jsonb_agg(rows ORDER BY rows#>>'{0,id}') FROM groups_by_guest),'[]'::jsonb),
   'staff',coalesce((SELECT jsonb_agg(jsonb_build_object('role',role,'shifts',shifts)
     ORDER BY role,shifts->>0) FROM people),'[]'::jsonb),
   'food',CASE WHEN food.net IS NOT NULL THEN coalesce((SELECT jsonb_agg(to_jsonb(o) ORDER BY o.id) FROM orders o),'[]'::jsonb) END
 )) FROM metrics,food;
$$;
REVOKE ALL ON FUNCTION public.assistant_digest_operating_projection(uuid,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated,service_role;


COMMIT;
