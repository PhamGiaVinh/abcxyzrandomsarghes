-- Aggregate only the frozen paid intersection. No new live seat or payment read.
BEGIN;
CREATE FUNCTION public.assistant_bot_seat_counts(reg jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE STRICT SECURITY INVOKER SET search_path='' AS $$
DECLARE seats jsonb:=reg->'seatCheck'; result jsonb;
BEGIN
 IF jsonb_typeof(reg->'created') IS DISTINCT FROM 'array'
 OR jsonb_typeof(reg->'bot') IS DISTINCT FROM 'array'
 OR jsonb_typeof(reg->'paid') IS DISTINCT FROM 'array'
 OR jsonb_typeof(seats->'botPaid') IS DISTINCT FROM 'array'
 OR jsonb_typeof(seats->'states') IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
 -- Each registration must occur once in created. Bot-paid must match the
 -- intersection by identifier, even when the wrong set has the same size.
 WITH memberships AS (
   SELECT value AS id,'created' AS bucket FROM jsonb_array_elements_text(reg->'created')
   UNION ALL SELECT value,'bot' FROM jsonb_array_elements_text(reg->'bot')
   UNION ALL SELECT value,'paid' FROM jsonb_array_elements_text(reg->'paid')
   UNION ALL SELECT value,'both' FROM jsonb_array_elements_text(seats->'botPaid')
   UNION ALL SELECT key,'state' FROM jsonb_each(seats->'states')
 ), grouped AS (
   SELECT id,count(*) FILTER(WHERE bucket='created') AS created,
     count(*) FILTER(WHERE bucket='bot') AS bot,count(*) FILTER(WHERE bucket='paid') AS paid,
     count(*) FILTER(WHERE bucket='both') AS both_count,count(*) FILTER(WHERE bucket='state') AS has_state,
     seats->'states'->>id AS state
   FROM memberships GROUP BY id
 )
 SELECT jsonb_build_object(
   'seated',count(*) FILTER(WHERE both_count=1 AND state='seated'),
   'waiting',count(*) FILTER(WHERE both_count=1 AND state='waiting'),
   'review',count(*) FILTER(WHERE both_count=1 AND state='review'),
   'closed',count(*) FILTER(WHERE both_count=1 AND state='closed'),
   'refunded',count(*) FILTER(WHERE both_count=1 AND state='refunded'))
 INTO result FROM grouped
 HAVING count(*) FILTER(WHERE id IS NULL OR id !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
   OR created<>1 OR bot>1 OR paid<>has_state OR both_count<>bot*paid
   OR (paid=1 AND (state IS NULL OR state NOT IN ('seated','waiting','review','closed','refunded'))))=0;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.assistant_bot_seat_counts(jsonb) FROM PUBLIC,anon,authenticated,service_role;

ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_bot_seats;
REVOKE ALL ON FUNCTION public.assistant_claim_before_bot_seats(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; counts jsonb;
BEGIN
 job:=public.assistant_claim_before_bot_seats(p_club,p_bot);
 IF job IS NULL OR NOT job ? 'seatCheck' THEN RETURN job; END IF;
 SELECT public.assistant_bot_seat_counts(report->'registrations') INTO STRICT counts
 FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF counts IS NULL THEN RETURN job-'seatCheck'; END IF;
 RETURN job||jsonb_build_object('botSeats',counts);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
