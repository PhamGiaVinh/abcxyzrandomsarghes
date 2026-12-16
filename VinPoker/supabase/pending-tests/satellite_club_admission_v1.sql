-- Disposable only. Supply a running tournament in the test session.
DO $probe$
DECLARE
  target uuid := current_setting('test.pilot_tournament')::uuid;
  own uuid;
  other uuid;
  phase integer;
BEGIN
  SELECT club_id INTO STRICT own FROM online_tournament_private.runtimes_v1 WHERE tournament_id=target;
  SELECT id INTO STRICT other FROM public.clubs WHERE id<>own LIMIT 1;
  IF EXISTS (SELECT FROM online_tournament_private.pilot_clubs_v1)
    OR NOT EXISTS (SELECT FROM online_tournament_private.entries_v1 WHERE tournament_id=target)
    OR EXISTS (SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) role_name
      WHERE has_table_privilege(role_name,'online_tournament_private.pilot_clubs_v1','SELECT,INSERT,UPDATE,DELETE')
         OR has_function_privilege(role_name,'online_tournament_private.require_pilot_club_v1()','EXECUTE'))
  THEN RAISE EXCEPTION 'pilot fixture or ACL mismatch'; END IF;

  INSERT INTO online_tournament_private.pilot_clubs_v1(club_id,approval_ref) VALUES(other,'TEST control');
  FOR phase IN 1..3 LOOP
    IF phase=2 THEN
      INSERT INTO online_tournament_private.pilot_clubs_v1(club_id,approval_ref) VALUES(own,'TEST temporary');
    ELSIF phase=3 THEN
      DELETE FROM online_tournament_private.pilot_clubs_v1 WHERE club_id=own;
    END IF;
    -- BEFORE INSERT runs before uniqueness, so a permitted duplicate must reach the PK.
    BEGIN
      INSERT INTO online_tournament_private.runtimes_v1
        SELECT * FROM online_tournament_private.runtimes_v1 WHERE tournament_id=target;
      RAISE EXCEPTION 'unexpected runtime insert';
    EXCEPTION WHEN unique_violation THEN
      IF phase<>2 THEN RAISE; END IF;
    WHEN insufficient_privilege THEN
      IF phase=2 OR SQLERRM<>'satellite_club_admission_closed' THEN RAISE; END IF;
    END;
    BEGIN
      INSERT INTO online_tournament_private.entries_v1
        SELECT * FROM online_tournament_private.entries_v1 WHERE tournament_id=target LIMIT 1;
      RAISE EXCEPTION 'unexpected entry insert';
    EXCEPTION WHEN unique_violation THEN
      IF phase<>2 THEN RAISE; END IF;
    WHEN insufficient_privilege THEN
      IF phase=2 OR SQLERRM<>'satellite_club_admission_closed' THEN RAISE; END IF;
    END;
  END LOOP;
  IF NOT EXISTS (SELECT FROM online_tournament_private.pilot_clubs_v1 WHERE club_id=other)
    THEN RAISE EXCEPTION 'control club changed'; END IF;
END $probe$;
