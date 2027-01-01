-- CRITICAL. This restores pre-gate behavior. Stop new preparation first and
-- obtain separate authorization. Archive the allowlist and preserve gameplay.
BEGIN;
DROP TRIGGER pilot_club_admission_v1 ON online_tournament_private.runtimes_v1;
DROP TRIGGER pilot_club_admission_v1 ON online_tournament_private.entries_v1;
DROP FUNCTION online_tournament_private.require_pilot_club_v1();
ALTER TABLE online_tournament_private.pilot_clubs_v1 RENAME TO pilot_clubs_v1_archived_513;
COMMIT;
