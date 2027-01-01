-- Retain all registrations, movements and the original source rules lock.
BEGIN;
DROP TRIGGER satellite_registration_stack_v1 ON public.tournament_registrations;
DROP FUNCTION private.satellite_registration_stack_v1();
COMMIT;
