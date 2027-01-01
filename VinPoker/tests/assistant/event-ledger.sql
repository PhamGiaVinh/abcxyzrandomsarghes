-- Local integration only. Real deployment needs its own reviewed migration.
CREATE SCHEMA ai_fixture;
CREATE TABLE ai_fixture.events (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  club_id uuid NOT NULL REFERENCES public.clubs,
  tournament_id uuid NOT NULL REFERENCES public.tournaments,
  registration_id uuid NOT NULL REFERENCES public.tournament_registrations,
  kind text NOT NULL CHECK (kind IN ('registration.created','cash.applied')),
  source_id uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (club_id,kind,source_id)
);
CREATE FUNCTION ai_fixture.capture() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF TG_TABLE_NAME = 'tournament_registrations' THEN
    INSERT INTO ai_fixture.events(club_id,tournament_id,registration_id,kind,source_id)
      VALUES (NEW.club_id,NEW.tournament_id,NEW.id,'registration.created',NEW.id);
  ELSIF NEW.purpose='buyin' AND NEW.direction='in' THEN
    INSERT INTO ai_fixture.events(club_id,tournament_id,registration_id,kind,source_id)
      VALUES (NEW.club_id,NEW.tournament_id,NEW.registration_id,'cash.applied',NEW.id);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION ai_fixture.capture() FROM PUBLIC;
CREATE TRIGGER ai_registration AFTER INSERT ON public.tournament_registrations
  FOR EACH ROW EXECUTE FUNCTION ai_fixture.capture();
CREATE TRIGGER ai_cash AFTER INSERT ON public.cashier_buyin_movements
  FOR EACH ROW EXECUTE FUNCTION ai_fixture.capture();
ALTER TABLE ai_fixture.events ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA ai_fixture TO authenticated;
GRANT SELECT ON ai_fixture.events TO authenticated;
CREATE POLICY cashier_reads_own_club ON ai_fixture.events FOR SELECT TO authenticated
  USING (public.is_club_cashier(auth.uid(),club_id));
