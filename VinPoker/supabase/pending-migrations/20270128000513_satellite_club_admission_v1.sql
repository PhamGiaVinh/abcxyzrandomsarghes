-- CRITICAL, pending only. Empty allowlist closes new online enrollments.
-- No change to cashier registrations, existing hands, recovery or ticket redemption.
-- Rollback only with new online preparation stopped, per the companion rollback.
BEGIN;
CREATE TABLE online_tournament_private.pilot_clubs_v1 (
  club_id uuid PRIMARY KEY REFERENCES public.clubs(id),
  authorized_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  approval_ref text NOT NULL CHECK (btrim(approval_ref) <> '')
);
ALTER TABLE online_tournament_private.pilot_clubs_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON online_tournament_private.pilot_clubs_v1 FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION online_tournament_private.require_pilot_club_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  club uuid;
BEGIN
  IF TG_TABLE_NAME = 'runtimes_v1' THEN
    SELECT t.club_id INTO club FROM public.tournaments t
      WHERE t.id = NEW.tournament_id AND t.club_id = NEW.club_id FOR SHARE;
  ELSE
    SELECT r.club_id INTO club FROM online_tournament_private.runtimes_v1 r
      WHERE r.tournament_id = NEW.tournament_id;
  END IF;

  -- Hold through commit so removing a club waits for any accepted snapshot.
  PERFORM 1 FROM online_tournament_private.pilot_clubs_v1 p
    WHERE p.club_id = club FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'satellite_club_admission_closed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION online_tournament_private.require_pilot_club_v1()
  FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER pilot_club_admission_v1 BEFORE INSERT ON online_tournament_private.runtimes_v1
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.require_pilot_club_v1();
CREATE TRIGGER pilot_club_admission_v1 BEFORE INSERT ON online_tournament_private.entries_v1
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.require_pilot_club_v1();
COMMIT;
