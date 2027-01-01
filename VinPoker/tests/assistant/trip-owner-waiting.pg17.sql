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
 IF jsonb_array_length(snap#>'{privateLookups,ticket}') IS DISTINCT FROM 27
 OR jsonb_array_length(snap#>'{privateLookups,journey}') IS DISTINCT FROM 6
 OR jsonb_array_length(snap#>'{privateLookups,accounts}') IS DISTINCT FROM 1
 THEN RAISE EXCEPTION 'missing private receipts in frozen report, count %', (SELECT count(*) FROM public.assistant_lookup_receipts); END IF;
 IF (SELECT count(*) FROM public.assistant_lookup_receipts e
     JOIN public.assistant_links l ON l.id=e.binding AND l.club_id=e.club_id AND l.bot=e.bot
     JOIN public.tournament_registrations r ON r.id=rid AND r.player_id=l.actor AND r.club_id=l.club_id
     WHERE e.bot=111 AND l.chat=81 AND e.kind='journey' AND e.update_id IN (1501,1502)
       AND (snap#>'{privateLookups,journey}') ? e.id::text)<>2
 THEN RAISE EXCEPTION 'missing linked recent journey sources'; END IF;
 IF (SELECT count(DISTINCT e.update_id) FROM public.assistant_lookup_receipts e
     JOIN public.assistant_links l ON l.id=e.binding AND l.club_id=e.club_id AND l.bot=e.bot
     JOIN public.tournament_registrations r ON r.id=rid AND r.player_id=l.actor AND r.club_id=l.club_id
     WHERE e.bot=111 AND l.chat=81 AND e.kind='ticket' AND e.update_id BETWEEN 12100 AND 12111
       AND e.message_id=5000+e.update_id AND (snap#>'{privateLookups,ticket}') ? e.id::text)<>12
 THEN RAISE EXCEPTION 'missing paid waiting sources for trip'; END IF;
END $$;
