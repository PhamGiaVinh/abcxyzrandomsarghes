DO $$
DECLARE club uuid:='92000000-0000-4000-8000-000000000001'; other uuid:='92000000-0000-4000-8000-000000000002';
 ts bigint:=floor(extract(epoch FROM clock_timestamp())); snap jsonb; cutoff timestamptz; full_day jsonb; meal uuid; rid uuid; orders jsonb; payments jsonb; food_reads jsonb;
BEGIN
 SELECT o.id,r.id,b.result#>'{services,orders}' INTO STRICT meal,rid,orders
 FROM public.tournament_registrations r JOIN public.assistant_fnb_quotes q ON q.registration_id=r.id
 JOIN public.fnb_orders o ON o.id=q.order_id AND o.club_id=r.club_id AND o.client_request_id='assistant:'||q.id::text
 JOIN public.assistant_bundles b ON b.result#>>'{registration,reference}'=r.reference_code
 JOIN public.assistant_journeys j ON j.id=b.journey AND j.binding=q.binding
 WHERE r.reference_code=current_setting('fixture.trip_reference') AND r.club_id=club;
 SELECT jsonb_agg(id ORDER BY id) INTO payments FROM public.cashier_buyin_movements WHERE registration_id=rid;
 SELECT jsonb_agg(e.id ORDER BY e.id) INTO food_reads FROM public.assistant_lookup_receipts e
 JOIN public.assistant_fnb_quotes q ON q.binding=e.binding AND q.order_id=meal
 WHERE e.club_id=club AND e.bot=111 AND e.kind='food' AND e.update_id IN (9,1603);
 IF jsonb_array_length(payments) IS DISTINCT FROM 2 OR jsonb_array_length(food_reads) IS DISTINCT FROM 2
 OR (SELECT count(*) FROM public.assistant_owner_support_days WHERE club_id=club AND report ? 'timezone'
    AND report#>'{food,created}'='[]'::jsonb AND report#>'{food,paid}'='[]'::jsonb
    AND report#>'{privateLookups,food}'='[]'::jsonb)<>2
 THEN RAISE EXCEPTION 'late food added to original window or missing linked sources'; END IF;
 IF (SELECT count(*) FROM public.assistant_lookup_receipts WHERE kind='ticket')<>32
 OR (SELECT count(*) FROM public.assistant_lookup_receipts WHERE kind='journey')<>9
 THEN RAISE EXCEPTION 'unexpected private lookup counts %',(SELECT count(*) FROM public.assistant_lookup_receipts); END IF;
 IF has_function_privilege('authenticated','public.assistant_lookup_accepted(uuid,bigint,bigint,bigint,bigint,bigint,text)','EXECUTE')
 OR has_table_privilege('service_role','public.assistant_lookup_receipts','INSERT')
 THEN RAISE EXCEPTION 'unexpected writer'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_lookup_accepted(club,111,81,ts,1100,999,'food')
 OR public.assistant_lookup_accepted(other,111,81,ts,9921,999,'ticket')
 OR public.assistant_lookup_accepted(club,111,81,ts-300,9922,999,'ticket')
 OR public.assistant_lookup_accepted(club,222,81,ts,9923,999,'ticket')
 THEN RAISE EXCEPTION 'misattributed event'; END IF;
 IF NOT public.assistant_lookup_accepted(club,111,81,ts,9924,999,'food')
 THEN RAISE EXCEPTION 'missing food event'; END IF;
 RESET ROLE;
 SELECT max(recorded_at) INTO cutoff FROM public.assistant_lookup_receipts;
 INSERT INTO public.assistant_owner_support_days(club_id,business_day,report)
 VALUES(club,current_date-9,jsonb_build_object('start',cutoff-interval '1 day','endExclusive',cutoff))
 RETURNING report INTO full_day;
 snap:=full_day->'privateLookups';
 IF full_day->'food' IS DISTINCT FROM jsonb_build_object('created',jsonb_build_array(meal),'paid',jsonb_build_array(meal),
    'cancelled','[]'::jsonb,'shipped','[]'::jsonb)
 OR full_day#>'{registrations,bot}' IS DISTINCT FROM jsonb_build_array(rid)
 OR (full_day#>'{registrations,movements}' @> payments) IS NOT TRUE
 OR jsonb_array_length(orders) IS DISTINCT FROM 2
 OR EXISTS(SELECT FROM jsonb_array_elements(orders) item WHERE
   CASE WHEN item->>'kind'='room' THEN full_day#>>ARRAY['bookings','rooms',item->>'id'] IS DISTINCT FROM '2'
   ELSE full_day#>'{bookings,rides}' IS DISTINCT FROM jsonb_build_array(item->>'id') END)
 THEN RAISE EXCEPTION 'four service sources do not reconcile'; END IF;
 IF snap->'food' IS DISTINCT FROM food_reads OR jsonb_array_length(snap->'accounts') IS DISTINCT FROM 1
 OR jsonb_array_length(snap->'ticket') IS DISTINCT FROM 32 OR jsonb_array_length(snap->'journey') IS DISTINCT FROM 9
 THEN RAISE EXCEPTION 'cutoff mismatch'; END IF;
 INSERT INTO public.assistant_owner_support_days(club_id,business_day,report)
 VALUES(club,current_date-8,jsonb_build_object('start',cutoff,'endExclusive',cutoff+interval '1 day'))
 RETURNING report->'privateLookups' INTO snap;
 IF jsonb_array_length(snap->'food') IS DISTINCT FROM 1 OR snap->'food' IS DISTINCT FROM snap->'accounts'
 THEN RAISE EXCEPTION 'missing boundary receipt'; END IF;
END $$;
\i supabase/pending-migrations/ROLLBACK_20270130000015_assistant_lookup_receipts.sql
DO $$
BEGIN
 IF to_regprocedure('public.assistant_lookup_accepted(uuid,bigint,bigint,bigint,bigint,bigint,text)') IS NOT NULL
 OR (SELECT count(*) FROM public.assistant_lookup_receipts)<>44
 OR (SELECT count(*) FROM public.assistant_owner_support_days WHERE report ? 'privateLookups')<>4
 OR NOT has_function_privilege('service_role','public.assistant_owner_claim(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'lookup rollback'; END IF;
END $$;
SELECT 'PASS private replies, distinct accounts, retry, club scope, cutoff, frozen correction and rollback';
