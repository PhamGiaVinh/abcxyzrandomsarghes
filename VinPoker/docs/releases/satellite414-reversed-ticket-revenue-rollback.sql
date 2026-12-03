-- Owner-gated rollback of414: only restore the pinned private reader.
-- Registrations, ticket transfers/reversals and closed snapshots stay intact.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $rollback$
DECLARE fn regprocedure:='floor_private.tour_revenue_live_source_v1(uuid)'::regprocedure;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=fn
  AND md5(replace(pg_get_functiondef(p.oid),chr(13),''))='3002fb38096ee7248b00b115f9334f97'
  AND pg_get_userbyid(p.proowner)='postgres' AND p.prosecdef AND p.provolatile='s'
  AND p.proconfig=ARRAY['search_path=""']::text[] AND p.proacl::text='{postgres=X/postgres}')THEN
  RAISE EXCEPTION 'satellite414_rollback_source_drift';
 END IF;
 EXECUTE $parent414$CREATE OR REPLACE FUNCTION floor_private.tour_revenue_live_source_v1(p_club_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ DECLARE v_tours jsonb; BEGIN  WITH receipts AS (
  SELECT r.*, f.paid_refunds,f.refund_amount,
   CASE WHEN jsonb_typeof(r.price_snapshot)='object' AND NOT EXISTS (
    SELECT 1 FROM unnest(ARRAY['buy_in','rake','service_fee','platform_fee','total_pay']) k
    WHERE jsonb_typeof(r.price_snapshot->k) IS DISTINCT FROM 'number'
   ) THEN r.price_snapshot ELSE NULL END AS price
  FROM public.tournament_registrations r
  JOIN public.tournaments t ON t.id=r.tournament_id AND t.club_id=p_club_id
  LEFT JOIN LATERAL (
   SELECT count(*) AS paid_refunds,coalesce(sum(amount),0) AS refund_amount
   FROM public.cashier_refund_requests f WHERE f.registration_id=r.id AND f.status='paid'
  ) f ON true
  WHERE r.cashier_paid_at IS NOT NULL OR r.status='confirmed'
 ), amounts AS (
  SELECT r.*,(price->>'buy_in')::numeric AS snap_buy,
   (price->>'rake')::numeric AS snap_rake,(price->>'service_fee')::numeric AS snap_service,
   (price->>'platform_fee')::numeric AS snap_platform,(price->>'total_pay')::numeric AS snap_total
  FROM receipts r
 ), classified AS (
  SELECT r.*,
   (club_id=p_club_id AND status IN ('pending','confirmed') AND paid_refunds=0
    AND ((price IS NOT NULL AND snap_buy=buy_in AND snap_total=total_pay
      AND snap_buy>=0 AND snap_rake>=0 AND snap_service>=0 AND snap_platform>=0
      AND snap_buy=trunc(snap_buy) AND snap_rake=trunc(snap_rake)
      AND snap_service=trunc(snap_service) AND snap_platform=trunc(snap_platform)
      AND snap_buy+snap_rake+snap_service+snap_platform=snap_total)
     OR (price_snapshot IS NULL AND total_pay=buy_in AND buy_in>=0
      AND coalesce(platform_fixed_fee,0)=0))) IS TRUE AS valid,
   (club_id=p_club_id AND status='cancelled' AND paid_refunds=1 AND refund_amount=total_pay) IS TRUE AS refunded
  FROM amounts r
 ), totals AS (
  SELECT tournament_id,count(*) FILTER(WHERE NOT refunded) AS paid_buys,
   count(*) FILTER(WHERE valid AND status='pending') AS waiting_seat_buys,
   count(DISTINCT player_id) FILTER(WHERE valid) AS unique_players,
   count(*) FILTER(WHERE NOT valid AND NOT refunded) AS unavailable_buys,
   count(*) FILTER(WHERE refunded) AS refunded_buys,
   coalesce(sum(coalesce(snap_rake,0)) FILTER(WHERE valid),0) AS rake,
   coalesce(sum(coalesce(snap_rake,0)) FILTER(WHERE valid AND coalesce(reference_code,'') NOT LIKE 'CASH-%' AND coalesce(reference_code,'') NOT LIKE 'REENTRY-%'),0) AS rake_online,
   coalesce(sum(coalesce(snap_rake,0)) FILTER(WHERE valid AND reference_code LIKE 'CASH-%'),0) AS rake_offline,
   coalesce(sum(coalesce(snap_rake,0)) FILTER(WHERE valid AND reference_code LIKE 'REENTRY-%'),0) AS rake_reentry,
   coalesce(sum(coalesce(snap_service,0)) FILTER(WHERE valid),0) AS service,
   coalesce(sum(coalesce(snap_platform,0)) FILTER(WHERE valid),0) AS platform_fee,
   coalesce(sum(total_pay) FILTER(WHERE valid),0) AS collected
  FROM classified GROUP BY tournament_id
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object(
  'tournamentId',t.id,'name',t.name,'eventDay',
    (t.start_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
  'registrationClosedAt',t.registration_closed_at,'provisional',true,
  'buyState',CASE WHEN t.registration_closed_at IS NOT NULL THEN 'closed'
    WHEN t.status IN ('completed','cancelled') OR t.live_status='finished' THEN 'terminal'
    ELSE 'open' END,
  'paidBuys',coalesce(a.paid_buys,0),'waitingSeatBuys',coalesce(a.waiting_seat_buys,0),
  'uniquePlayers',coalesce(a.unique_players,0),'refundedBuys',coalesce(a.refunded_buys,0),
  'unavailableBuys',coalesce(a.unavailable_buys,0),
  'rake',CASE WHEN coalesce(a.unavailable_buys,0)=0 THEN coalesce(a.rake,0) END,
  'rakeOnline',CASE WHEN coalesce(a.unavailable_buys,0)=0 THEN coalesce(a.rake_online,0) END,
  'rakeOffline',CASE WHEN coalesce(a.unavailable_buys,0)=0 THEN coalesce(a.rake_offline,0) END,
  'rakeReentry',CASE WHEN coalesce(a.unavailable_buys,0)=0 THEN coalesce(a.rake_reentry,0) END,
  'serviceFee',CASE WHEN coalesce(a.unavailable_buys,0)=0 THEN coalesce(a.service,0) END,
  'platformFee',CASE WHEN coalesce(a.unavailable_buys,0)=0 THEN coalesce(a.platform_fee,0) END,
  'collected',CASE WHEN coalesce(a.unavailable_buys,0)=0 THEN coalesce(a.collected,0) END
 ) ORDER BY t.start_time DESC NULLS LAST,t.id),'[]'::jsonb) INTO v_tours
 FROM public.tournaments t LEFT JOIN totals a ON a.tournament_id=t.id
 WHERE t.club_id=p_club_id;
 RETURN jsonb_build_object('clubId',p_club_id,'asOf',statement_timestamp(),'tours',v_tours);
END $function$$parent414$;
 IF md5(replace(pg_get_functiondef(fn),chr(13),''))<>'f2910dffa900cac31c60216e2b8e08b9'THEN
  RAISE EXCEPTION 'satellite414_rollback_parent_mismatch';
 END IF;
END $rollback$;
COMMIT;
