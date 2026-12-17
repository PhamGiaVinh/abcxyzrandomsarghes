-- CRITICAL HOLD. Requires canonical move 42 and registration notice with carry.
-- Suspend moves before recovery. Existing receipts and outbox history stay intact.
-- A replacement seat ticket is not a second buy-in. Keep source validation first.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $patch$
DECLARE
  target regprocedure;
  original text;
  changed text;
  expected text;
  src text;
  def text;
  metadata jsonb;
BEGIN
  FOR target,original,changed,expected IN VALUES
    ('public.move_player_seat_v2(uuid,uuid,integer,bigint,bigint,uuid)'::regprocedure,
     'SET seat_id=v_new_seat_id,seat_number=p_to_seat_number,',
     'SET seat_id=v_new_seat_id,seat_number=p_to_seat_number,table_id=v_destination_table.game_table_id,',
     '412bd8684a1e3b0aa236d82941a8a297'),
    ('private.capture_registration_receipt_notice_v1()'::regprocedure,
     'INSERT INTO private.registration_notice_settings_v1(club_id)',
     $notice$IF NEW.draw_type='manual_move' THEN RETURN NEW; END IF;
  INSERT INTO private.registration_notice_settings_v1(club_id)$notice$,
     '56c0ee1eca296c19cffa966ba66d148e')
  LOOP
    SELECT replace(p.prosrc,chr(13),''),replace(pg_get_functiondef(p.oid),chr(13),''),
           to_jsonb(p)-'prosrc'
      INTO STRICT src,def,metadata FROM pg_proc p WHERE p.oid=target AND p.proowner='postgres'::regrole;
    IF md5(replace(src,original,changed))<>expected
       OR length(def)-length(replace(def,original,''))<>length(original)
       OR strpos(src,changed)>0 THEN
      RAISE EXCEPTION 'move_notice_definition_drift %',target;
    END IF;
    EXECUTE replace(def,original,changed);
    IF NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=target AND to_jsonb(p)-'prosrc'=metadata
        AND replace(p.prosrc,chr(13),'')=replace(src,original,changed)) THEN
      RAISE EXCEPTION 'move_notice_metadata_or_body_drift %',target;
    END IF;
  END LOOP;
END $patch$;
COMMIT;
