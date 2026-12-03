-- CRITICAL draft. Classify an audited, fully compensated ticket redemption
-- separately from a cash refund. Preserve all registrations, prices and value
-- documents; a cancelled row without exact reversal evidence stays unavailable.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
DO $patch$
DECLARE
  fn regprocedure := 'floor_private.tour_revenue_live_source_v1(uuid)'::regprocedure;
  body text;
  needle text;
  replacement text;
BEGIN
  SELECT replace(pg_get_functiondef(p.oid), chr(13), '') INTO body
  FROM pg_proc p
  WHERE p.oid = fn AND pg_get_userbyid(p.proowner) = 'postgres'
    AND p.prosecdef AND p.provolatile = 's'
    AND p.proconfig = ARRAY['search_path=""']::text[]
    AND p.proacl::text = '{postgres=X/postgres}';
  IF body IS NULL OR md5(body) <> 'f2910dffa900cac31c60216e2b8e08b9' THEN
    RAISE EXCEPTION 'satellite414_revenue_parent_drift';
  END IF;

  needle := $old$   (club_id=p_club_id AND status='cancelled' AND paid_refunds=1 AND refund_amount=total_pay) IS TRUE AS refunded$old$;
  replacement := needle || $new$,
   -- Do not consult current ticket status: the immutable reversal belongs to
   -- this original registration and its original conserved value transfer.
   (club_id=p_club_id AND status='cancelled' AND paid_refunds=0
    AND price IS NOT NULL AND price->>'tender'='satellite_ticket'
    AND snap_buy=buy_in AND snap_total=total_pay AND snap_platform=0
    AND coalesce(platform_fixed_fee,0)=0
    AND snap_buy+snap_rake+snap_service=snap_total
    AND EXISTS (
      SELECT 1
      FROM public.satellite_redemption_reversals reversal
      JOIN public.satellite_ticket_value_transfers transfer
        ON transfer.id=reversal.original_transfer_id
        AND transfer.ticket_id=reversal.ticket_id
        AND transfer.registration_id=reversal.registration_id
        AND transfer.club_id=reversal.club_id
        AND transfer.source_tournament_id=reversal.source_tournament_id
        AND transfer.target_tournament_id=reversal.target_tournament_id
        AND transfer.target_credit_vnd=reversal.target_debit_vnd
        AND transfer.source_debit_vnd=reversal.source_credit_vnd
      WHERE reversal.registration_id=r.id AND reversal.club_id=p_club_id
        AND reversal.target_tournament_id=r.tournament_id
        AND reversal.ticket_id::text=price->>'ticket_id'
        AND transfer.target_credit_vnd=snap_total
        AND transfer.source_debit_vnd=snap_total
        AND transfer.target_buy_in_vnd=snap_buy
        AND transfer.target_rake_vnd=snap_rake
        AND transfer.target_service_fee_vnd=snap_service
        AND snap_buy>=0 AND snap_rake>=0 AND snap_service>=0
    )) IS TRUE AS ticket_reversed$new$;
  IF length(body)-length(replace(body,needle,'')) <> length(needle) THEN
    RAISE EXCEPTION 'satellite414_classifier_patch_not_unique';
  END IF;
  body := replace(body,needle,replacement);

  needle := 'count(*) FILTER(WHERE NOT refunded) AS paid_buys';
  IF length(body)-length(replace(body,needle,'')) <> length(needle) THEN
    RAISE EXCEPTION 'satellite414_paid_count_patch_not_unique';
  END IF;
  body := replace(body,needle,'count(*) FILTER(WHERE NOT refunded AND NOT ticket_reversed) AS paid_buys');
  needle := 'count(*) FILTER(WHERE NOT valid AND NOT refunded) AS unavailable_buys';
  IF length(body)-length(replace(body,needle,'')) <> length(needle) THEN
    RAISE EXCEPTION 'satellite414_unavailable_count_patch_not_unique';
  END IF;
  body := replace(body,needle,'count(*) FILTER(WHERE NOT valid AND NOT refunded AND NOT ticket_reversed) AS unavailable_buys');
  EXECUTE body;
END $patch$;
COMMIT;
