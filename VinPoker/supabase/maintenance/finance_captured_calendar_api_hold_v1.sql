-- Owner-gated API hold only. Preserve V1, all reports and money history.
BEGIN;
DO $$ BEGIN
 IF current_user<>'postgres'
 OR md5(replace(pg_get_functiondef('public.get_club_finance_summary_v2(date,date,uuid)'::regprocedure),chr(13),''))
    IS DISTINCT FROM 'e6195e0be21c7bf8a684f12f8d39ca34'
 OR md5(replace(pg_get_functiondef('public.get_club_finance_summary(timestamptz,timestamptz,uuid)'::regprocedure),chr(13),''))
    IS DISTINCT FROM 'a90e29499e6c36d8551a0df656358c79'
 THEN RAISE EXCEPTION 'finance_captured_calendar_hold_drift'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.get_club_finance_summary_v2(date,date,uuid) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
