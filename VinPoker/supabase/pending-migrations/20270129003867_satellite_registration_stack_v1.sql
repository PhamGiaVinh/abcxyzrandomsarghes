-- A first registration freezes Satellite source rules. Reject an unusable
-- starting stack before that freeze, while the organizer can still fix it.
-- Rollback uses ROLLBACK_20270129003867_satellite_registration_stack_v1.sql.
BEGIN;
CREATE FUNCTION private.satellite_registration_stack_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  stack public.tournaments.starting_stack%TYPE;
BEGIN
  -- Serialize admission with edits to this Satellite. Read the locked row
  -- even for valid stacks so a concurrent edit cannot invalidate the check.
  SELECT t.starting_stack INTO stack
  FROM public.tournaments t
  WHERE t.id=NEW.tournament_id AND t.operations_mode='satellite'
  FOR SHARE;
  IF FOUND AND (stack IS NULL OR stack <= 0) THEN
    RAISE EXCEPTION 'satellite_starting_stack_required' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.satellite_registration_stack_v1()
  FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER satellite_registration_stack_v1
  BEFORE INSERT ON public.tournament_registrations
  FOR EACH ROW EXECUTE FUNCTION private.satellite_registration_stack_v1();
COMMIT;
