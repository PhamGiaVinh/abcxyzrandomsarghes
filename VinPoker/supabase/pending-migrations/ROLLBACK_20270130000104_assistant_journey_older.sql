BEGIN;
DROP FUNCTION public.assistant_journey_recent(uuid,bigint,bigint,bigint);
DROP FUNCTION public.assistant_journey_older(uuid,bigint,bigint,bigint,uuid);
ALTER FUNCTION public.assistant_journey_recent_before_pages(uuid,bigint,bigint,bigint) RENAME TO assistant_journey_recent;
GRANT EXECUTE ON FUNCTION public.assistant_journey_recent(uuid,bigint,bigint,bigint) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
