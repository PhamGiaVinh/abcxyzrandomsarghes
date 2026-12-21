-- Disposable canonical304 TEST only. Run after the channel migration, before buy-state.
BEGIN READ ONLY;
DO $test$
DECLARE
 total bigint;
 paid bigint;
 bad bigint;
BEGIN
 WITH clubs AS (SELECT DISTINCT club_id FROM public.tournaments WHERE club_id IS NOT NULL),
 receipts AS (
   SELECT item FROM clubs c CROSS JOIN LATERAL
    jsonb_array_elements(floor_private.tour_revenue_live_source_v1(c.club_id)->'tours') item
 )
 SELECT count(*), count(*) FILTER (WHERE (item->>'paidBuys')::int>0 AND (item->>'unavailableBuys')::int=0),
 count(*) FILTER (WHERE NOT (item ?& ARRAY['rake','rakeOnline','rakeOffline','rakeReentry','unavailableBuys'])
 OR CASE WHEN (item->>'unavailableBuys')::int>0 THEN
    coalesce(item->>'rake',item->>'rakeOnline',item->>'rakeOffline',item->>'rakeReentry') IS NOT NULL
 ELSE item->>'rake' IS NULL OR (item->>'rake')::numeric IS DISTINCT FROM
    (item->>'rakeOnline')::numeric+(item->>'rakeOffline')::numeric+(item->>'rakeReentry')::numeric END)
 INTO total,paid,bad FROM receipts;
 IF total=0 OR paid=0 OR bad<>0 THEN
  RAISE EXCEPTION 'receipt304_invalid_coverage_or_totals';
 END IF;
END $test$;
ROLLBACK;
