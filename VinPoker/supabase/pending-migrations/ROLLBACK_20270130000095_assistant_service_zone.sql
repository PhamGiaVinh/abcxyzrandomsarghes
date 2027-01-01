-- Existing workers fall back to explicit UTC and recheck any pending quote.
BEGIN;
DROP FUNCTION public.assistant_service_zone(uuid,bigint,bigint);
COMMIT;
