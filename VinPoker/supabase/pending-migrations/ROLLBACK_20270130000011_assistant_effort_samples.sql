-- Accepted receipts retain the exact sample set used at delivery.
BEGIN;
DROP FUNCTION public.assistant_compute_work(uuid,date,integer,date,date);
ALTER FUNCTION public.assistant_work_before_samples(uuid,date,integer,date,date) RENAME TO assistant_compute_work;
COMMIT;
