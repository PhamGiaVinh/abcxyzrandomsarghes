-- Runtime assertions on an isolated current65+calendar TEST composition.
-- Transaction rollback preserves the existing ST receipt/financial cohort.
BEGIN;
SET LOCAL timezone='UTC';
DO $catalog$ BEGIN
 ASSERT to_regprocedure('public.get_club_finance_summary_v2(date,date,uuid)')IS NOT NULL,'calendar_v2_missing';
 ASSERT NOT has_function_privilege('anon','public.get_club_finance_summary_v2(date,date,uuid)','EXECUTE'),'calendar_anon_grant';
 ASSERT NOT has_function_privilege('service_role','public.get_club_finance_summary_v2(date,date,uuid)','EXECUTE'),'calendar_service_grant';
 ASSERT has_function_privilege('authenticated','public.get_club_finance_summary_v2(date,date,uuid)','EXECUTE'),'calendar_authenticated_missing';
 ASSERT NOT (SELECT prosecdef FROM pg_proc WHERE oid='public.get_club_finance_summary_v2(date,date,uuid)'::regprocedure),'calendar_definer';
END $catalog$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','2bb06de1-61a4-46f4-8aff-ba1dcffd4c72',true);
SELECT set_config('request.jwt.claim.role','authenticated',true);
DO $owner$
DECLARE actual jsonb;source jsonb;metadata text[]:=ARRAY['fromDate','toDate','clubId','periodFrom','periodTo','periodEndExclusive','timeZone'];bad date[];
BEGIN
 actual:=public.get_club_finance_summary_v2('2026-12-08','2026-12-08','ed0c245d-e35e-4b5a-a9c5-ea8dc52b07fe');
 PERFORM set_config('TimeZone','Asia/Ho_Chi_Minh',true);
 source:=public.get_club_finance_summary('2026-12-07 17:00:00+00','2026-12-08 16:59:59.999999+00','ed0c245d-e35e-4b5a-a9c5-ea8dc52b07fe');
 ASSERT actual-metadata=source,'calendar_changed_source_fields';
 ASSERT actual->>'timeZone'='Asia/Ho_Chi_Minh' AND(actual->>'periodEndExclusive')::boolean,'calendar_scope';
 ASSERT(actual->>'periodFrom')::timestamptz='2026-12-07 17:00:00+00'::timestamptz,'calendar_start';
 ASSERT(actual->>'periodTo')::timestamptz='2026-12-08 17:00:00+00'::timestamptz,'calendar_end';
 PERFORM set_config('TimeZone','America/New_York',true);
 ASSERT actual=public.get_club_finance_summary_v2('2026-12-08','2026-12-08','ed0c245d-e35e-4b5a-a9c5-ea8dc52b07fe'),'calendar_session_timezone_drift';
 FOREACH bad SLICE 1 IN ARRAY ARRAY[ARRAY[NULL::date,date '2026-12-08'],ARRAY[date '2026-12-08',NULL::date],ARRAY[date '2026-12-09',date '2026-12-08'],ARRAY[date '-infinity',date '2026-12-08'],ARRAY[date '2026-12-08',date 'infinity']] LOOP
  BEGIN PERFORM public.get_club_finance_summary_v2(bad[1],bad[2],'ed0c245d-e35e-4b5a-a9c5-ea8dc52b07fe');RAISE EXCEPTION 'calendar_invalid_date_accepted';
  EXCEPTION WHEN invalid_parameter_value THEN ASSERT SQLERRM='finance_report_invalid_dates','calendar_wrong_invalid_reason';END;
 END LOOP;
END $owner$;
-- The Cashier actor remains unable to read owner financial reports.
SELECT set_config('request.jwt.claim.sub','3d5d843d-5da7-4a06-8036-c01daf1278af',true);
DO $foreign$ BEGIN
 BEGIN PERFORM public.get_club_finance_summary_v2('2026-12-08','2026-12-08','ed0c245d-e35e-4b5a-a9c5-ea8dc52b07fe');RAISE EXCEPTION 'calendar_foreign_actor_accepted';
 EXCEPTION WHEN insufficient_privilege THEN ASSERT SQLERRM='forbidden','calendar_wrong_foreign_reason';END;
END $foreign$;
RESET ROLE;
-- Explicit native TEST-only expense facts straddle both ends of the UTC+7 day.
-- No provider/till/expense approval command runs; the entire fixture rolls back.
INSERT INTO public.club_expenses(club_id,category,amount_vnd,incurred_at,entered_by,description)
SELECT 'ed0c245d-e35e-4b5a-a9c5-ea8dc52b07fe',(enum_range(NULL::public.expense_category))[1],amount,at_time,
 '2bb06de1-61a4-46f4-8aff-ba1dcffd4c72','TEST calendar boundary rollback'
FROM(VALUES(101,'2026-12-07 16:59:59.999999+00'::timestamptz),(211,'2026-12-07 17:00:00+00'::timestamptz),
 (307,'2026-12-08 16:59:59.999999+00'::timestamptz),(401,'2026-12-08 17:00:00+00'::timestamptz))v(amount,at_time);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','2bb06de1-61a4-46f4-8aff-ba1dcffd4c72',true);
DO $boundary$ DECLARE r jsonb; BEGIN
 r:=public.get_club_finance_summary_v2('2026-12-08','2026-12-08','ed0c245d-e35e-4b5a-a9c5-ea8dc52b07fe');
 ASSERT (r#>>'{cost,clubExpenses}')::numeric=518,'calendar_microsecond_boundaries';
 ASSERT (public.get_club_finance_summary_v2('2026-12-07','2026-12-07','ed0c245d-e35e-4b5a-a9c5-ea8dc52b07fe')#>>'{cost,clubExpenses}')::numeric=101,'calendar_previous_day';
 ASSERT (public.get_club_finance_summary_v2('2026-12-09','2026-12-09','ed0c245d-e35e-4b5a-a9c5-ea8dc52b07fe')#>>'{cost,clubExpenses}')::numeric=401,'calendar_next_day';
END $boundary$;
RESET ROLE;
INSERT INTO public.club_accountants(club_id,user_id)VALUES('ed0c245d-e35e-4b5a-a9c5-ea8dc52b07fe','3d5d843d-5da7-4a06-8036-c01daf1278af');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','3d5d843d-5da7-4a06-8036-c01daf1278af',true);
DO $accountant$ BEGIN
 ASSERT (public.get_club_finance_summary_v2('2026-12-08','2026-12-08','ed0c245d-e35e-4b5a-a9c5-ea8dc52b07fe')#>>'{cost,clubExpenses}')::numeric=518,'calendar_accountant_scope';
END $accountant$;
ROLLBACK;
