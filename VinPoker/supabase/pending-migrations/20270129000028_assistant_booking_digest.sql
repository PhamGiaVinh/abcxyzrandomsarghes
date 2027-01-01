-- Stop capture by disabling this trigger. Historical revisions stay unchanged.
BEGIN;
CREATE INDEX assistant_journey_results ON public.assistant_journeys(binding)
 WHERE result IS NOT NULL;
CREATE FUNCTION public.assistant_snapshot_bookings() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE summary jsonb;
BEGIN
 WITH items AS (
 SELECT j.id AS journey,o->>'id' AS ticket,o->>'kind' AS kind,o->>'status' AS state,
 jsonb_array_length(o->'slots') AS units
 FROM public.assistant_links l JOIN public.assistant_journeys j ON j.binding=l.id
 CROSS JOIN LATERAL jsonb_array_elements(j.result->'orders') o
 WHERE l.club_id=NEW.club_id AND j.result IS NOT NULL
 AND (j.result->>'checked_at')::timestamptz >= (NEW.report->>'start')::timestamptz
 AND (j.result->>'checked_at')::timestamptz < (NEW.report->>'endExclusive')::timestamptz
 )
 SELECT jsonb_build_object(
 'rooms',coalesce(jsonb_object_agg(ticket,units) FILTER(WHERE kind='room' AND state='CONFIRMED'),'{}'),
 'rides',coalesce(jsonb_agg(ticket ORDER BY ticket) FILTER(WHERE kind='ride' AND state='CONFIRMED'),'[]'),
 'review',coalesce(jsonb_agg(ticket ORDER BY ticket) FILTER(WHERE state='NEEDS_REVIEW'),'[]'),
 'journeys',coalesce(jsonb_object_agg(ticket,journey),'{}'))
 INTO summary FROM items;
 NEW.report:=NEW.report||jsonb_build_object('bookings',summary);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_bookings() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_bookings BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_bookings();

ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_with_registrations;
REVOKE ALL ON FUNCTION public.assistant_claim_with_registrations(uuid,bigint) FROM service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; summary jsonb; rooms integer; nights integer;
BEGIN
 job:=public.assistant_claim_with_registrations(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report->'bookings' INTO STRICT summary FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF summary IS NULL THEN RETURN job; END IF;
 SELECT count(*),coalesce(sum(value::integer),0) INTO rooms,nights FROM jsonb_each_text(summary->'rooms');
 RETURN job||jsonb_build_object('rooms',rooms,'nights',nights,'rides',jsonb_array_length(summary->'rides'),
 'bookingReview',jsonb_array_length(summary->'review'));
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
