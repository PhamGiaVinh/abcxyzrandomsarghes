-- Supersedes unshipped 20270129000017_assistant_daily_activation.sql for targeted activation only.
-- Separate activation gate. After approval verify 3 ticks. Rollback with
-- SELECT cron.unschedule('assistant-owner-support-daily'); preserve snapshots.
BEGIN;
SET LOCAL lock_timeout='1s';
SET LOCAL statement_timeout='10s';
DO $guard$
DECLARE cmd text:=$cmd$SET lock_timeout='1s'; SET statement_timeout='10s'; SELECT public.assistant_run_daily();$cmd$;
 v_scheduled_id bigint;
BEGIN
 IF current_user<>'postgres' OR NOT EXISTS(SELECT FROM pg_proc
 WHERE oid=to_regprocedure('public.assistant_run_daily()') AND proowner=current_user::regrole
 AND prosecdef AND proconfig=ARRAY['search_path=""'])
 OR has_function_privilege('anon','public.assistant_run_daily()','EXECUTE')
 OR has_function_privilege('authenticated','public.assistant_run_daily()','EXECUTE')
 OR has_function_privilege('service_role','public.assistant_run_daily()','EXECUTE')
 THEN RAISE EXCEPTION 'unexpected worker scope'; END IF;
 IF EXISTS(SELECT FROM cron.job WHERE jobname='assistant-owner-support-daily'
 OR command LIKE '%assistant_run_daily%') THEN RAISE EXCEPTION 'conflicting daily job'; END IF;
 v_scheduled_id:=cron.schedule_in_database('assistant-owner-support-daily','*/5 * * * *',cmd,current_database(),NULL,true);
 IF NOT EXISTS(SELECT FROM cron.job WHERE jobid=v_scheduled_id AND username=current_user AND active
 AND database=current_database() AND schedule='*/5 * * * *' AND command=cmd)
 THEN RAISE EXCEPTION 'daily job mismatch'; END IF;
END $guard$;
COMMIT;
