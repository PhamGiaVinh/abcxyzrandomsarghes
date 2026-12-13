BEGIN;
DROP FUNCTION public.variance_history_resolve(uuid,uuid,uuid,text,bigint,text,text,text);
DROP FUNCTION public.variance_history_commit(uuid,uuid,bigint,text,bigint,text,text,text,jsonb,jsonb,jsonb,jsonb,text,bigint);
DROP FUNCTION floor_private.variance_history_core(uuid,uuid,bigint,text,bigint,text,text,text,jsonb,jsonb,jsonb,jsonb);
DROP FUNCTION public.variance_history_access(uuid,uuid);
DROP FUNCTION floor_private.variance_history_allowed(uuid,uuid);
COMMIT;
