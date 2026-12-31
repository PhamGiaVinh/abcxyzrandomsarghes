-- Disposable cluster only. Exercise both a failing first batch and a mixed retry.
BEGIN;
CREATE TEMP TABLE failures(n int PRIMARY KEY,club_id uuid UNIQUE, enabled boolean);
INSERT INTO failures SELECT n,gen_random_uuid(),n<=11 FROM generate_series(1,12) n;
-- The full schema enforces a single club per owner. The reduced fixture has no auth.users.
ALTER TABLE failures ADD COLUMN test_owner uuid DEFAULT '91000000-0000-4000-8000-000000000001';
SELECT current_database()='vinpoker_ops_ai_archive' AS archived_retry \gset
\if :archived_retry
UPDATE failures SET test_owner=gen_random_uuid();
INSERT INTO auth.users(id) SELECT test_owner FROM failures;
\endif
INSERT INTO public.clubs(id,owner_id,name,region,status)
 SELECT club_id,test_owner,'TEST DAILY '||n,'HCM','approved' FROM failures;
INSERT INTO public.club_settings(club_id,timezone)
 SELECT f.club_id,s.timezone FROM failures f CROSS JOIN public.club_settings s
 WHERE s.club_id='92000000-0000-4000-8000-000000000001'
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
INSERT INTO public.assistant_daily_optins(club_id,owner_id,enabled_at)
 SELECT club_id,test_owner,now()-interval '1 day'+n*interval '1 second' FROM failures;
CREATE FUNCTION pg_temp.reject_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT FROM pg_temp.failures WHERE club_id=NEW.club_id AND enabled)
 THEN RAISE EXCEPTION 'synthetic report detail'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER test_daily_failure AFTER INSERT ON public.assistant_owner_support_days
 FOR EACH ROW EXECUTE FUNCTION pg_temp.reject_snapshot();
DO $$
DECLARE n_done int;
BEGIN
 n_done:=public.assistant_run_daily();
 IF n_done<>0 OR EXISTS(SELECT FROM public.assistant_owner_support_days d JOIN failures f USING(club_id))
 THEN RAISE EXCEPTION 'failed report retained'; END IF;
 n_done:=public.assistant_run_daily();
 IF n_done<>1 OR NOT EXISTS(SELECT FROM public.assistant_owner_support_days d JOIN failures f USING(club_id) WHERE n=12)
 THEN RAISE EXCEPTION 'healthy tenant starved'; END IF;
 IF (SELECT count(DISTINCT club_id) FROM public.assistant_daily_failures)<>11 OR
    EXISTS(SELECT FROM public.assistant_daily_failures x WHERE x.error_code<>'P0001' OR to_jsonb(x)::text LIKE '%synthetic%')
 THEN RAISE EXCEPTION 'missing or sensitive failure record'; END IF;
 UPDATE failures SET enabled=false;
 DELETE FROM public.assistant_daily_optins WHERE club_id=(SELECT club_id FROM failures WHERE n=1);
 n_done:=public.assistant_run_daily();
 IF n_done<>10 THEN RAISE EXCEPTION 'retry count %',n_done; END IF;
 IF public.assistant_run_daily()<>0 THEN RAISE EXCEPTION 'unexpected replay'; END IF;
 IF EXISTS(SELECT FROM failures f LEFT JOIN public.assistant_owner_support_days d USING(club_id)
  GROUP BY f.n HAVING count(d.business_day)<>CASE WHEN f.n=1 THEN 0 ELSE 1 END)
 THEN RAISE EXCEPTION 'replay or ignored opt-out'; END IF;
 IF has_table_privilege('authenticated','public.assistant_daily_failures','SELECT')
 OR has_table_privilege('service_role','public.assistant_daily_failures','SELECT')
 OR has_table_privilege('anon','public.assistant_daily_failures','SELECT')
 OR has_function_privilege('service_role','public.assistant_run_daily()','EXECUTE')
 THEN RAISE EXCEPTION 'worker evidence exposed'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS daily batch failure isolation, fairness, redacted audit, retry, opt-out and replay';
