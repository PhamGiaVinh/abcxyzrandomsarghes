-- Rollback: restore assistant_owner_claim from 105 with CREATE OR REPLACE,
-- then drop assistant_booking_support_counts(jsonb). Keep all snapshots.
BEGIN;
CREATE FUNCTION public.assistant_booking_support_counts(b jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 WITH orders AS (
   SELECT b->'journeys'->>o.id AS journey,
     CASE WHEN jsonb_typeof(b->'reviewEvidence'->o.id->'tickets') IS DISTINCT FROM 'object' THEN 'missing'
       WHEN b->'reviewEvidence'->o.id->'tickets'='{}'::jsonb THEN 'none'
       WHEN EXISTS(SELECT FROM jsonb_each_text(b->'reviewEvidence'->o.id->'tickets') t WHERE t.value='open') THEN 'open'
       ELSE 'closed' END AS state
   FROM jsonb_array_elements_text(b->'review') o(id)
 ), groups AS (
   SELECT journey,CASE WHEN count(DISTINCT state)=1 THEN min(state) ELSE 'missing' END AS state
   FROM orders GROUP BY journey
 )
 SELECT CASE WHEN b ? 'reviewEvidence' AND count(*)=count(journey) THEN
   jsonb_build_object('total',count(*),'open',count(*) FILTER(WHERE state='open'),
    'closed',count(*) FILTER(WHERE state='closed'),'none',count(*) FILTER(WHERE state='none'),
    'missing',count(*) FILTER(WHERE state='missing')) END FROM groups
$$;
REVOKE ALL ON FUNCTION public.assistant_booking_support_counts(jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; summary jsonb; counts jsonb; support jsonb;
BEGIN
 job:=public.assistant_claim_before_seat_counts(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report#>'{registrations,seatCheck}',public.assistant_booking_support_counts(report->'bookings')
 INTO STRICT summary,support FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF support IS NOT NULL THEN job:=job||jsonb_build_object('bookingSupport',support); END IF;
 IF summary IS NULL THEN RETURN job; END IF;
 SELECT jsonb_build_object('botPaid',jsonb_array_length(summary->'botPaid'),
   'seated',count(*) FILTER(WHERE value='seated'),'waiting',count(*) FILTER(WHERE value='waiting'),
   'review',count(*) FILTER(WHERE value='review'),'closed',count(*) FILTER(WHERE value='closed'),
   'refunded',count(*) FILTER(WHERE value='refunded'))
 INTO counts FROM jsonb_each_text(summary->'states');
 RETURN job||jsonb_build_object('seatCheck',counts);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
