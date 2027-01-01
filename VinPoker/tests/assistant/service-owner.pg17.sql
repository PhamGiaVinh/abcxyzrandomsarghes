-- Only the disposable ticket-service fixture. Two projections of the same window.
DO $$
DECLARE
 rev integer:=current_setting('fixture.service_revision')::int;
 a uuid:='92000000-0000-4000-8000-000000000001';
 link uuid; registration uuid; tour uuid; expected jsonb; snap jsonb; prior jsonb;
 day date:=(now() AT TIME ZONE 'UTC')::date;
BEGIN
 IF current_database()<>'vp_ai_00' OR current_user<>'vp_fixture'
   OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
   OR rev NOT IN (1,2) THEN RAISE EXCEPTION 'isolated service fixture required'; END IF;

 SELECT l.id,r.id,r.tournament_id INTO STRICT link,registration,tour
 FROM public.assistant_links l
 JOIN public.tournament_registrations r ON r.player_id=l.actor AND r.club_id=l.club_id
 JOIN public.tournament_entries e ON e.registration_id=r.id AND e.player_id=l.actor AND e.tournament_id=r.tournament_id
 JOIN public.assistant_fnb_quotes q ON q.binding=l.id AND q.registration_id=r.id AND q.destination->>'entry'=e.id::text
 JOIN public.fnb_orders o ON o.id=q.order_id AND o.club_id=a AND o.guest_seat=4 AND o.subtotal_vnd=40000 AND o.status='paid'
 JOIN public.tournament_seats old ON old.id::text=q.destination->>'seat' AND old.entry_id=e.id
 JOIN public.tournament_seats cur ON cur.id=e.seat_id AND cur.entry_id=e.id AND cur.table_session_id=old.table_session_id
 JOIN public.table_sessions s ON s.id=cur.table_session_id AND s.club_id=a AND s.tournament_id=r.tournament_id
 WHERE l.club_id=a AND l.bot=111 AND l.chat=81 AND (l.revoked_at IS NOT NULL)=(rev=2)
   AND r.reference_code='VINREGWAIT0001' AND r.total_pay=1000000 AND r.status='confirmed'
   AND NOT old.is_active AND old.seat_number=4 AND cur.is_active AND cur.seat_number=6
   AND s.id::text=q.destination->>'session' AND s.game_table_id=o.table_ref;
 IF NOT (SELECT count(*)=2 AND sum(amount)=1000000 AND sum(applied_amount)=1000000
   AND bool_and(club_id=a AND tournament_id=tour AND direction='in' AND purpose='buyin')
   AND array_agg(amount::bigint ORDER BY amount)=ARRAY[400000,600000]::bigint[]
   FROM public.cashier_buyin_movements WHERE registration_id=registration)
 THEN RAISE EXCEPTION 'cashier split mismatch'; END IF;

 -- Four direct ticket reads, six sets of six language probes, two payment choices and three repeat lookups.
 WITH probes AS (
   SELECT unnest(ARRAY[898,899,901,902,930,931,950,951,952]) AS n,'ticket' AS kind
   UNION ALL SELECT base+i,'ticket' FROM unnest(ARRAY[10000,10010,11000,11010]) base,generate_series(0,5) i
   UNION ALL SELECT n,'ticket' FROM generate_series(12100,12111) n
   UNION ALL SELECT unnest(ARRAY[9,903,940,941,970,971,972]),'food'
 )
 SELECT jsonb_build_object('accounts',jsonb_agg(r.id) FILTER(WHERE p.n=898),
   'ticket',jsonb_agg(r.id ORDER BY r.id) FILTER(WHERE p.kind='ticket'),
   'food',jsonb_agg(r.id ORDER BY r.id) FILTER(WHERE p.kind='food'),'journey','[]'::jsonb)
 INTO expected FROM probes p JOIN public.assistant_lookup_receipts r
 ON r.update_id=p.n AND r.kind=p.kind AND r.club_id=a AND r.bot=111 AND r.binding=link
 AND ((p.n NOT BETWEEN 12100 AND 12111 AND p.n NOT IN (930,931,940,941,950,951,952,970,971,972))
      OR r.message_id=5000+p.n)
 HAVING count(*)=52;
 IF expected IS NULL OR (SELECT count(*) FROM public.assistant_lookup_receipts)<>52
 THEN RAISE EXCEPTION 'unexpected service receipt counts %', (SELECT count(*) FROM public.assistant_lookup_receipts); END IF;
 INSERT INTO public.assistant_owner_support_days(club_id,business_day,revision,report)
 VALUES(a,day,rev,jsonb_build_object('start',day::timestamp AT TIME ZONE 'UTC','endExclusive',(day+1)::timestamp AT TIME ZONE 'UTC'))
 RETURNING report->'privateLookups' INTO snap;
 SELECT report->'privateLookups' INTO STRICT prior FROM public.assistant_owner_support_days
 WHERE club_id=a AND business_day=day AND revision=1;
 IF snap IS DISTINCT FROM expected OR prior IS DISTINCT FROM snap THEN RAISE EXCEPTION 'service KPI attribution'; END IF;
END $$;
