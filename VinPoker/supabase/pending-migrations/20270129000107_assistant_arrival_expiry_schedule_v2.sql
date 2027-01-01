-- Supersedes unshipped 20270129000048_assistant_arrival_expiry_schedule.sql for targeted activation only.
-- Separate activation gate. After approval verify 3 ticks. Rollback with
-- SELECT cron.unschedule('assistant-arrival-draft-expiry'); keep the withdrawal markers.
BEGIN;
SET LOCAL lock_timeout='1s';
SET LOCAL statement_timeout='10s';
DO $guard$
DECLARE cmd text:=$cmd$SET lock_timeout='1s'; SET statement_timeout='10s'; SELECT public.assistant_expire_arrival_drafts();$cmd$;
 v_scheduled_id bigint;
BEGIN
 IF current_user<>'postgres' OR NOT EXISTS(SELECT FROM pg_proc
 WHERE oid=to_regprocedure('public.assistant_expire_arrival_drafts()') AND proowner=current_user::regrole
 AND prosecdef AND proconfig=ARRAY['search_path=""'])
 OR has_function_privilege('anon','public.assistant_expire_arrival_drafts()','EXECUTE')
 OR has_function_privilege('authenticated','public.assistant_expire_arrival_drafts()','EXECUTE')
 OR has_function_privilege('service_role','public.assistant_expire_arrival_drafts()','EXECUTE')
 THEN RAISE EXCEPTION 'unexpected worker scope'; END IF;
 IF EXISTS(SELECT FROM cron.job WHERE jobname='assistant-arrival-draft-expiry'
 OR command LIKE '%assistant_expire_arrival_drafts%') THEN RAISE EXCEPTION 'conflicting arrival expiry job'; END IF;
 v_scheduled_id:=cron.schedule_in_database('assistant-arrival-draft-expiry','*/5 * * * *',cmd,current_database(),NULL,true);
 IF NOT EXISTS(SELECT FROM cron.job WHERE jobid=v_scheduled_id AND username=current_user AND active
 AND database=current_database() AND schedule='*/5 * * * *' AND command=cmd)
 THEN RAISE EXCEPTION 'arrival expiry job mismatch'; END IF;
END $guard$;
COMMIT;
