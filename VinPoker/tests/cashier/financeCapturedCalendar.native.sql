-- Native regression for the reviewed current-schema financial parent.
-- Synthetic SQL claims and expense fixtures only; every fact rolls back.
-- This does not qualify genuine Auth, provider execution or the owner UI.
BEGIN;
SET LOCAL timezone='UTC';
DO $scope$ BEGIN
 IF current_user<>'postgres' OR current_database()<>'postgres'
 OR current_setting('vinpoker.isolated_finance_calendar',true) IS DISTINCT FROM 'captured-a90'
 OR (SELECT shobj_description(oid,'pg_database') FROM pg_database WHERE datname=current_database())
    IS DISTINCT FROM 'vinpoker-owned-native-current-auth-3d09-20261211'
 OR md5(replace(pg_get_functiondef('public.get_club_finance_summary(timestamptz,timestamptz,uuid)'::regprocedure),chr(13),''))
    IS DISTINCT FROM 'a90e29499e6c36d8551a0df656358c79'
 OR EXISTS(SELECT 1 FROM pg_extension WHERE extname IN('http','pg_net'))
 THEN RAISE EXCEPTION 'captured_calendar_requires_owned_native_fixture'; END IF;
 IF to_regprocedure('public.get_club_finance_summary_v2(date,date,uuid)') IS NULL
 THEN RAISE EXCEPTION 'captured_calendar_adapter_missing'; END IF;
END $scope$;
CREATE TEMP TABLE calendar_parent_before AS
SELECT pg_get_functiondef(p.oid) definition,p.proowner,p.proacl,p.proconfig,p.prosecdef,p.provolatile
FROM pg_proc p WHERE oid='public.get_club_finance_summary(timestamptz,timestamptz,uuid)'::regprocedure;
DO $acl$ BEGIN
 ASSERT has_function_privilege('authenticated','public.get_club_finance_summary_v2(date,date,uuid)','EXECUTE');
 ASSERT NOT has_function_privilege('anon','public.get_club_finance_summary_v2(date,date,uuid)','EXECUTE');
 ASSERT NOT has_function_privilege('service_role','public.get_club_finance_summary_v2(date,date,uuid)','EXECUTE');
 ASSERT NOT (SELECT prosecdef FROM pg_proc WHERE oid='public.get_club_finance_summary_v2(date,date,uuid)'::regprocedure);
END $acl$;
INSERT INTO auth.users(id,is_sso_user,is_anonymous)
VALUES('cf264000-0000-4000-8000-000000000001',false,false),
      ('cf264000-0000-4000-8000-000000000002',false,false);
INSERT INTO public.clubs(id,name,region,owner_id,bot_enabled)
VALUES('cf264000-0000-4000-8000-000000000011','TEST captured calendar X','TEST','cf264000-0000-4000-8000-000000000001',false),
      ('cf264000-0000-4000-8000-000000000012','TEST captured calendar Y','TEST','cf264000-0000-4000-8000-000000000002',false);
INSERT INTO public.club_expenses(club_id,category,amount_vnd,incurred_at,entered_by,description)
SELECT 'cf264000-0000-4000-8000-000000000011',(enum_range(NULL::public.expense_category))[1],amount,at_time,
 'cf264000-0000-4000-8000-000000000001','TEST rollback calendar boundary'
FROM(VALUES(101,'2026-12-07 16:59:59.999999+00'::timestamptz),(211,'2026-12-07 17:00:00+00'::timestamptz),
 (307,'2026-12-08 16:59:59.999999+00'::timestamptz),(401,'2026-12-08 17:00:00+00'::timestamptz))v(amount,at_time);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','cf264000-0000-4000-8000-000000000001',true);
SELECT set_config('request.jwt.claims','{"sub":"cf264000-0000-4000-8000-000000000001","role":"authenticated"}',true);
DO $dates$
DECLARE actual jsonb;original jsonb;bad date[];metadata text[]:=ARRAY['fromDate','toDate','clubId','periodFrom','periodTo','periodEndExclusive','timeZone'];
BEGIN
 actual:=public.get_club_finance_summary_v2('2026-12-08','2026-12-08','cf264000-0000-4000-8000-000000000011');
 original:=public.get_club_finance_summary('2026-12-07 17:00:00+00','2026-12-08 16:59:59.999999+00','cf264000-0000-4000-8000-000000000011');
 ASSERT actual-metadata=original,'captured_calendar_changed_source_fields';
 ASSERT (actual#>>'{cost,clubExpenses}')::numeric=518,'captured_calendar_current_day';
 ASSERT (public.get_club_finance_summary_v2('2026-12-07','2026-12-07','cf264000-0000-4000-8000-000000000011')#>>'{cost,clubExpenses}')::numeric=101,'captured_calendar_previous_day';
 ASSERT (public.get_club_finance_summary_v2('2026-12-09','2026-12-09','cf264000-0000-4000-8000-000000000011')#>>'{cost,clubExpenses}')::numeric=401,'captured_calendar_next_day';
 ASSERT (actual->>'periodFrom')::timestamptz='2026-12-07 17:00:00+00'::timestamptz;
 ASSERT (actual->>'periodTo')::timestamptz='2026-12-08 17:00:00+00'::timestamptz;
 ASSERT (actual->>'periodEndExclusive')::boolean AND actual->>'timeZone'='Asia/Ho_Chi_Minh';
 PERFORM set_config('TimeZone','America/New_York',true);
 ASSERT actual=public.get_club_finance_summary_v2('2026-12-08','2026-12-08','cf264000-0000-4000-8000-000000000011'),'captured_calendar_session_zone';
 FOREACH bad SLICE 1 IN ARRAY ARRAY[ARRAY[NULL::date,date '2026-12-08'],ARRAY[date '2026-12-08',NULL::date],ARRAY[date '2026-12-09',date '2026-12-08'],ARRAY[date '-infinity',date '2026-12-08'],ARRAY[date '2026-12-08',date 'infinity']] LOOP
  BEGIN PERFORM public.get_club_finance_summary_v2(bad[1],bad[2],'cf264000-0000-4000-8000-000000000011');RAISE EXCEPTION 'captured_calendar_invalid_accepted';
  EXCEPTION WHEN invalid_parameter_value THEN ASSERT SQLERRM='finance_report_invalid_dates'; END;
 END LOOP;
 BEGIN PERFORM public.get_club_finance_summary_v2('2026-12-08','2026-12-08','cf264000-0000-4000-8000-000000000012');RAISE EXCEPTION 'captured_calendar_foreign_club_accepted';
 EXCEPTION WHEN insufficient_privilege THEN ASSERT SQLERRM='forbidden'; END;
END $dates$;
RESET ROLE;
DO $preserved$ BEGIN
 ASSERT (SELECT definition=pg_get_functiondef(p.oid) AND b.proowner=p.proowner AND b.proacl IS NOT DISTINCT FROM p.proacl
  AND b.proconfig IS NOT DISTINCT FROM p.proconfig AND b.prosecdef=p.prosecdef AND b.provolatile=p.provolatile
  FROM pg_proc p CROSS JOIN calendar_parent_before b WHERE p.oid='public.get_club_finance_summary(timestamptz,timestamptz,uuid)'::regprocedure),
 'captured_calendar_parent_changed';
END $preserved$;
ROLLBACK;
