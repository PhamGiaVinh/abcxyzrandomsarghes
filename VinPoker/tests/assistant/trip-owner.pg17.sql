DO $$
DECLARE rid uuid; tour uuid; club uuid; trip uuid; room text; ride text; payments jsonb;
 report_data jsonb; registrations jsonb; bookings jsonb; span jsonb; prior jsonb; due date; job jsonb;
BEGIN
 SELECT r.id,r.tournament_id,r.club_id,b.journey INTO STRICT rid,tour,club,trip
 FROM public.tournament_registrations r JOIN public.assistant_bundles b
 ON b.result#>>'{registration,reference}'=r.reference_code
 WHERE r.reference_code=current_setting('fixture.trip_reference');
 SELECT hotel->>'id',car->>'id' INTO STRICT room,ride FROM public.assistant_bundles b
 CROSS JOIN LATERAL jsonb_array_elements(b.result#>'{services,orders}') hotel
 CROSS JOIN LATERAL jsonb_array_elements(b.result#>'{services,orders}') car
 WHERE b.journey=trip AND hotel->>'kind'='room' AND car->>'kind'='ride';
 SELECT jsonb_agg(id ORDER BY id) INTO STRICT payments FROM public.cashier_buyin_movements WHERE registration_id=rid;
 IF jsonb_array_length(payments) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'missing installments'; END IF;
 -- A snapshot ending at the exact registration timestamp must exclude this whole trip.
 INSERT INTO public.assistant_owner_support_days(club_id,business_day,report)
 SELECT club,current_date-5,jsonb_build_object('start',committed_at-interval '1 day','endExclusive',committed_at)
 FROM public.tournament_registrations WHERE id=rid RETURNING report INTO STRICT report_data;
 IF (report_data#>'{registrations,created}' ? rid::text) IS NOT FALSE
 OR (report_data#>'{registrations,bot}' ? rid::text) IS NOT FALSE
 OR (report_data#>'{registrations,movements}' ?| ARRAY[payments->>0,payments->>1]) IS NOT FALSE
 OR (report_data#>'{bookings,journeys}' ?| ARRAY[room,ride]) IS NOT FALSE
 THEN RAISE EXCEPTION 'trip outside snapshot window'; END IF;
 -- Exercise capture triggers with the live fixture window, without waiting for tomorrow's scheduler.
 SELECT business_day,report INTO STRICT due,prior FROM public.assistant_owner_support_days
 WHERE club_id=club AND report ? 'timezone';
 IF prior#>>ARRAY['registrations','seatCheck','states',rid::text] IS DISTINCT FROM 'waiting'
 THEN RAISE EXCEPTION 'rewritten waiting snapshot'; END IF;
 span:=prior-'registrations'-'bookings';
 INSERT INTO public.assistant_owner_support_days(club_id,business_day,revision,report)
 VALUES(club,due,2,span) RETURNING report INTO report_data;
 IF report_data#>>ARRAY['registrations','seatCheck','states',rid::text] IS DISTINCT FROM 'seated'
 OR report_data->'privateLookups' IS DISTINCT FROM prior->'privateLookups'
 THEN RAISE EXCEPTION 'missing seated trip'; END IF;
 registrations:=report_data->'registrations';
 bookings:=report_data->'bookings';
 IF registrations->'bot' IS DISTINCT FROM jsonb_build_array(rid)
 OR registrations#>>ARRAY['botTours',rid::text] IS DISTINCT FROM tour::text
 OR (registrations->'created' @> jsonb_build_array(rid)) IS NOT TRUE
 OR (registrations->'paid' @> jsonb_build_array(rid)) IS NOT TRUE
 OR (registrations->'movements' @> payments) IS NOT TRUE
 OR bookings->'rooms' IS DISTINCT FROM jsonb_build_object(room,2)
 OR bookings->'rides' IS DISTINCT FROM jsonb_build_array(ride)
 OR bookings->'journeys' IS DISTINCT FROM jsonb_build_object(room,trip,ride,trip)
 THEN RAISE EXCEPTION 'trip source mismatch %',report_data; END IF;
 INSERT INTO public.assistant_owner_support_days(club_id,business_day,report)
 SELECT id,current_date,span FROM public.clubs WHERE id<>club AND name LIKE 'AI TEST %'
 RETURNING report INTO STRICT report_data;
 IF report_data#>'{registrations,bot}' IS DISTINCT FROM '[]'::jsonb
 OR report_data#>'{bookings,journeys}' IS DISTINCT FROM '{}'::jsonb
 OR (report_data#>'{registrations,created}' ? rid::text) IS NOT FALSE
 OR (report_data#>'{registrations,paid}' ? rid::text) IS NOT FALSE
 OR (report_data#>'{registrations,movements}' ?| ARRAY[payments->>0,payments->>1]) IS NOT FALSE
 OR report_data ? 'privateLookups'
 THEN RAISE EXCEPTION 'cross-club trip source'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_owner_claim(club,111) IS NOT NULL THEN RAISE EXCEPTION 'player bot claim'; END IF;
 -- Roll back only the SQL probe so the Deno worker can claim this same revision.
 BEGIN
 job:=public.assistant_owner_claim(club,222);
 IF (job @> '{"revision":2,"chat":82,"botOrders":1,"rooms":1,"nights":2,"rides":1,"seatCheck":{"botPaid":1}}') IS NOT TRUE
 OR job#>>'{seatCheck,seated}' IS DISTINCT FROM (SELECT count(*)::text FROM jsonb_each_text(registrations#>'{seatCheck,states}') WHERE value='seated')
 OR job#>>'{seatCheck,waiting}' IS DISTINCT FROM (SELECT count(*)::text FROM jsonb_each_text(registrations#>'{seatCheck,states}') WHERE value='waiting')
 OR job->'privateLookups' IS DISTINCT FROM '{"accounts":1,"ticket":27,"food":0,"journey":6}'::jsonb
 OR job::text LIKE '%'||rid::text||'%'
 OR public.assistant_owner_claim(club,222) IS NOT NULL
 THEN RAISE EXCEPTION 'owner claim mismatch %',job; END IF;
 RAISE SQLSTATE 'Z0001';
 EXCEPTION WHEN SQLSTATE 'Z0001' THEN NULL;
 END;
END $$;
