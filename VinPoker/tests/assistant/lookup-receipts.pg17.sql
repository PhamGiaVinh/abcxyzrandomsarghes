DO $$
DECLARE club uuid:='92000000-0000-4000-8000-000000000001'; other uuid:='92000000-0000-4000-8000-000000000002';
 ts bigint:=floor(extract(epoch FROM clock_timestamp())); snap jsonb; cutoff timestamptz;
BEGIN
 IF (SELECT count(*) FROM public.assistant_lookup_receipts WHERE kind='ticket')<>20
 OR (SELECT count(*) FROM public.assistant_lookup_receipts WHERE kind='journey')<>7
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
 RETURNING report->'privateLookups' INTO snap;
 IF jsonb_array_length(snap->'food') IS DISTINCT FROM 0 OR jsonb_array_length(snap->'accounts') IS DISTINCT FROM 1
 OR jsonb_array_length(snap->'ticket') IS DISTINCT FROM 20 OR jsonb_array_length(snap->'journey') IS DISTINCT FROM 7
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
 OR (SELECT count(*) FROM public.assistant_lookup_receipts)<>28
 OR (SELECT count(*) FROM public.assistant_owner_support_days WHERE report ? 'privateLookups')<>4
 OR NOT has_function_privilege('service_role','public.assistant_owner_claim(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'lookup rollback'; END IF;
END $$;
SELECT 'PASS private replies, distinct accounts, retry, club scope, cutoff, frozen correction and rollback';
