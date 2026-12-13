-- Roll back tracker-repair-preview first. Preserve receipts and originals.
DROP FUNCTION public.variance_open_batch(uuid,uuid,uuid,uuid,uuid,bigint,bigint,jsonb);
