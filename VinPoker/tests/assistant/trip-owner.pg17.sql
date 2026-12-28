-- Run only after the local Telegram bundle has been settled and moved.
\i supabase/pending-migrations/20270129000016_assistant_daily_schedule.sql
\i supabase/pending-migrations/20270129000018_assistant_owner_delivery.sql
\i supabase/pending-migrations/20270129000024_assistant_registration_digest.sql
\i supabase/pending-migrations/20270129000028_assistant_booking_digest.sql
\i supabase/pending-migrations/20270129000101_assistant_tour_sources.sql
DO $$
DECLARE rid uuid; tour uuid; club uuid; trip uuid; room text; ride text; payments jsonb;
 report_data jsonb; registrations jsonb; bookings jsonb; span jsonb;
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
 SELECT club,current_date-1,jsonb_build_object('start',committed_at-interval '1 day','endExclusive',committed_at)
 FROM public.tournament_registrations WHERE id=rid RETURNING report INTO STRICT report_data;
 IF (report_data#>'{registrations,created}' ? rid::text) IS NOT FALSE
 OR (report_data#>'{registrations,bot}' ? rid::text) IS NOT FALSE
 OR (report_data#>'{registrations,movements}' ?| ARRAY[payments->>0,payments->>1]) IS NOT FALSE
 OR (report_data#>'{bookings,journeys}' ?| ARRAY[room,ride]) IS NOT FALSE
 THEN RAISE EXCEPTION 'trip outside snapshot window'; END IF;
 -- Exercise capture triggers with the live fixture window, without waiting for tomorrow's scheduler.
 span:=jsonb_build_object('start',statement_timestamp()-interval '1 day','endExclusive',statement_timestamp());
 INSERT INTO public.assistant_owner_support_days(club_id,business_day,report)
 VALUES(club,current_date,span) RETURNING report INTO report_data;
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
 THEN RAISE EXCEPTION 'cross-club trip source'; END IF;
END $$;
