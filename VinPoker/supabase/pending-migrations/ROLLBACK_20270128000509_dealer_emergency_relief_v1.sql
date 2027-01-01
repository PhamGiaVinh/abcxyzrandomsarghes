-- Disable the affected worker before rollback. Preserve committed reservations.
DROP FUNCTION public.worker_reserve_emergency_relief_v1(uuid,uuid,uuid,uuid,integer,timestamptz,uuid);
