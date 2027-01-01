-- Owner only. Combine verified base allocations with whole paid PT receipts.
-- No inference from the rate or amount. Never allocate idle time or write payroll.
BEGIN;
DO $$ BEGIN
 IF (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
   FROM pg_proc WHERE oid='public.assistant_tour_dealer_days(uuid,date,integer,uuid)'::regprocedure)
   IS DISTINCT FROM '840f3137a6d07d85d720e2e172dff003fe588eb1faf76a633c62464392de1d19'
 THEN RAISE EXCEPTION 'dealer day reader drift'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.assistant_tour_dealer_days(p_club uuid,p_day date,p_revision integer,p_tour uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE base jsonb; result jsonb; hi timestamptz;
BEGIN
 -- Reuse the Owner, club, frozen registration and revision checks.
 base:=public.assistant_tour_base_days(p_club,p_day,p_revision,p_tour);
 hi:=(base->>'endExclusive')::timestamptz;
 WITH days AS (
   SELECT (d->>'day')::date AS day,(d->>'revision')::integer AS rev,d->'items' AS items
   FROM jsonb_array_elements(base->'days') d
 ), monthly AS (
   SELECT (i->>'assignment')::uuid AS assignment,(i->>'amount')::numeric AS amount
   FROM days CROSS JOIN LATERAL jsonb_array_elements(items) i
 ), journals AS MATERIALIZED (
   -- No attribution on days without this tournament in the approved report scope.
   SELECT d.day,d.rev,public.assistant_tour_expenses(p_club,d.day,d.rev,p_tour) AS journal
   FROM days d JOIN public.assistant_owner_support_days s ON s.club_id=p_club AND s.business_day=d.day AND s.revision=d.rev
   WHERE EXISTS(SELECT FROM jsonb_each_text(s.report#>'{registrations,botTours}') b
     WHERE b.value=p_tour::text AND (s.report#>'{registrations,bot}') ? b.key)
 ), receipts AS MATERIALIZED (
   SELECT j.day,j.rev,r,(r->>'id')::uuid AS id
   FROM journals j CROSS JOIN LATERAL jsonb_array_elements(journal->'ptReceipts') r
 ), segments AS (
   SELECT r.id,w.dealer_id,(part->>'attendance_id')::uuid AS attendance,
     tstzrange((part->>'segment_start')::timestamptz,(part->>'segment_end')::timestamptz,'[)') AS span
   FROM receipts r JOIN public.dealer_pt_wage_payments w ON w.id=r.id AND w.club_id=p_club
   CROSS JOIN LATERAL jsonb_array_elements(w.accrual_policy_snapshot->'rate_segments') part
   WHERE w.voided_at IS NULL AND w.voided_by IS NULL AND w.amount_vnd=(r.r->>'amount')::bigint
 ), pieces AS (
   SELECT s.id,x.id AS assignment,x.assigned_at,x.released_at,
     s.span * tstzrange(x.assigned_at,x.released_at,'[)') AS part
   FROM segments s JOIN public.dealer_assignments x ON x.club_id=p_club AND x.attendance_id=s.attendance
     AND x.dealer_id=s.dealer_id AND x.assigned_at<upper(s.span) AND x.released_at>lower(s.span)
   JOIN public.table_sessions t ON t.id=x.table_session_id AND t.club_id=p_club AND t.tournament_id=p_tour
   WHERE t.closed_at<=hi AND x.status='completed' AND x.released_at<=hi
     AND NOT EXISTS(SELECT FROM public.dealer_assignments y WHERE y.id<>x.id
       AND (y.dealer_id=x.dealer_id OR y.table_id=x.table_id)
       AND y.assigned_at<x.released_at AND (y.released_at IS NULL OR y.released_at>x.assigned_at))
 ), covered AS (
   SELECT assignment FROM pieces
   GROUP BY assignment,assigned_at,released_at
   HAVING range_agg(part)=tstzmultirange(tstzrange(assigned_at,released_at,'[)'))
      AND sum(upper(part)-lower(part))=released_at-assigned_at
 ), totals AS (
   SELECT (SELECT sum(amount) FROM monthly) AS salary,
     (SELECT sum((r->>'amount')::numeric) FROM receipts) AS pt,
     (SELECT count(*) FROM covered) AS paid_count,
     EXISTS(SELECT FROM journals WHERE journal->'ptMonths' IS DISTINCT FROM '[]'::jsonb
       OR journal->'ptOverlaps' IS DISTINCT FROM '[]'::jsonb) AS conflict
 )
 SELECT jsonb_build_object('base',base,'partTimeAssignments',paid_count,'conflict',conflict,
   'receipts',coalesce((SELECT jsonb_agg(r.r||jsonb_build_object('day',r.day,'revision',r.rev,
     'assignments',coalesce((SELECT jsonb_agg(DISTINCT p.assignment ORDER BY p.assignment) FROM pieces p WHERE p.id=r.id),'[]'::jsonb))
     ORDER BY r.day,r.id) FROM receipts r),'[]'::jsonb),
   'subtotal',CASE WHEN NOT conflict AND base->>'pendingDays'='0' AND (base->>'assignments')::bigint>0
     AND (base->>'verified')::bigint+paid_count=(base->>'assignments')::bigint
     AND (SELECT count(DISTINCT assignment) FROM monthly)=(base->>'verified')::bigint
     AND NOT EXISTS(SELECT FROM monthly JOIN pieces USING(assignment))
     AND NOT EXISTS(SELECT FROM pieces LEFT JOIN covered USING(assignment) WHERE covered.assignment IS NULL)
     AND (SELECT count(*) FROM receipts)=(SELECT count(DISTINCT id) FROM pieces)
     THEN (coalesce(salary,0)+coalesce(pt,0))::text END)
 INTO result FROM totals;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.assistant_tour_dealer_days(uuid,date,integer,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_tour_dealer_days(uuid,date,integer,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
