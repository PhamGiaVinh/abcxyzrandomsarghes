\i supabase/pending-migrations/20270129000016_assistant_daily_schedule.sql
\i supabase/pending-migrations/20270129000018_assistant_owner_delivery.sql
\i supabase/pending-migrations/20270129000024_assistant_registration_digest.sql
\i supabase/pending-migrations/20270129000028_assistant_booking_digest.sql
\i supabase/pending-migrations/20270129000101_assistant_tour_sources.sql
\i supabase/pending-migrations/20270129000105_assistant_paid_seats.sql
\i supabase/pending-migrations/20270129000112_assistant_busted_seat_digest.sql

DO $$
DECLARE club uuid; rid uuid; actor uuid; link uuid; zone text; due date; snap jsonb;
BEGIN
 SELECT r.club_id,r.id,c.owner_id INTO STRICT club,rid,actor
 FROM public.tournament_registrations r JOIN public.clubs c ON c.id=r.club_id
 WHERE r.reference_code=current_setting('fixture.trip_reference');
 SELECT name INTO STRICT zone FROM pg_timezone_names WHERE name LIKE 'Etc/GMT%'
 AND extract(hour FROM statement_timestamp() AT TIME ZONE name) BETWEEN 8 AND 18 LIMIT 1;
 due:=(statement_timestamp() AT TIME ZONE zone)::date-1;
 INSERT INTO public.club_settings(club_id,timezone) VALUES(club,zone) ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES(club,actor,111,82,statement_timestamp()) RETURNING id INTO link;
 INSERT INTO public.assistant_daily_optins(club_id,owner_id) VALUES(club,actor);
 INSERT INTO public.assistant_owner_channels(club_id,binding,bot) VALUES(club,link,222);
 -- Freeze the same artificial cohort for both revisions. Only the current Floor proof changes.
 INSERT INTO public.assistant_owner_support_days(club_id,business_day,report)
 VALUES(club,due,jsonb_build_object('timezone',zone,'start',statement_timestamp()-interval '1 day',
   'endExclusive',statement_timestamp())) RETURNING report INTO snap;
 IF snap#>>ARRAY['registrations','seatCheck','states',rid::text] IS DISTINCT FROM 'waiting'
 OR snap#>'{registrations,seatCheck,botPaid}' IS DISTINCT FROM jsonb_build_array(rid)
 THEN RAISE EXCEPTION 'missing paid waiting trip'; END IF;
END $$;
