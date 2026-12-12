-- CLI scaffold20261211043034. CRITICAL source-only missing30/32 ancestors.
-- Exact original30 read token/snapshot and original32 display trigger/patches.
-- Existing exact private display helper, participation and v5 remain unchanged.
-- No full30/32 replay or version aliases. No historical display backfill.
-- Recovery: hold consumers and retain committed seats/chips/tickets/history;
-- restore exact definitions only through separately reviewed forward recovery.
BEGIN;
DO $admit$
DECLARE dependency record;
 pins constant jsonb:='[{"acl":["postgres=X/postgres","authenticated=X/postgres"],"hash":"3bdc172b5e4a4da80bbbe4b1a8f1a9de","owner":"postgres","config":["search_path=\"\""],"signature":"public.move_player_seat_v2(uuid,uuid,integer,bigint,bigint,uuid)"},{"acl":["postgres=X/postgres"],"hash":"3233c35769cfbf2dbee4aee3a5d2b09d","owner":"postgres","config":["search_path=\"\""],"signature":"floor_private.floor_apply_tracker_moves_after_hand_v1()"},{"acl":["postgres=X/postgres","authenticated=X/postgres"],"hash":"8b17d37622d8e3aad982e8ac4736c6c2","owner":"postgres","config":["search_path=\"\""],"signature":"public.floor_break_table_v5(uuid,bigint,uuid,text,text)"},{"acl":["postgres=X/postgres","authenticated=X/postgres"],"hash":"9c02f956920214000c7089676123cb36","owner":"postgres","config":["search_path=\"\""],"signature":"public.get_floor_tournament_table_roster_v3(uuid)"},{"acl":["postgres=X/postgres","authenticated=X/postgres"],"hash":"4849ae19f6f74aadbde26ba4e86c2e8b","owner":"postgres","config":["search_path=\"\""],"signature":"public.get_floor_tournament_table_roster_v5(uuid)"},{"acl":["postgres=X/postgres"],"hash":"f8a4eac6cc3eae47d0ba51c1d06d159c","owner":"postgres","config":["search_path=\"\""],"signature":"floor_private.floor_break_plan_rows_v1(uuid,uuid)"},{"acl":["postgres=X/postgres"],"hash":"3ec6dd6e4db2e8f75602d2c62a925910","owner":"postgres","config":["search_path=\"\""],"signature":"floor_private.tournament_participation_v1(uuid)"},{"acl":["postgres=X/postgres"],"hash":"b7f94cbd3c2df431d317d6ba8180edbf","owner":"postgres","config":["search_path=\"\""],"signature":"floor_private.tournament_entry_display_v1(uuid,uuid,uuid,integer)"},{"acl":["=X/postgres","postgres=X/postgres","anon=X/postgres","authenticated=X/postgres","service_role=X/postgres"],"hash":"754a878cd17019d6cb0b27aad6a10e84","owner":"postgres","config":null,"signature":"public.is_club_tracker(uuid,uuid)"},{"acl":["=X/postgres","postgres=X/postgres","anon=X/postgres","authenticated=X/postgres","service_role=X/postgres"],"hash":"28967d0f86ef7c2ed5c583884a67214c","owner":"postgres","config":["search_path=public"],"signature":"public.is_club_floor(uuid,uuid)"}]'::jsonb;
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'captured_display_writer_parent_drift';END IF;
 FOR dependency IN SELECT * FROM jsonb_to_recordset(pins)AS x(signature text,hash text,owner text,acl text[],config text[]) LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure(dependency.signature)AND p.proowner=dependency.owner::regrole AND p.proacl::text[]=dependency.acl AND p.proconfig IS NOT DISTINCT FROM dependency.config AND md5(replace(pg_get_functiondef(p.oid),chr(13),''))=dependency.hash)OR(SELECT count(*)FROM pg_proc p WHERE p.pronamespace=(SELECT pronamespace FROM pg_proc WHERE oid=to_regprocedure(dependency.signature))AND p.proname=(SELECT proname FROM pg_proc WHERE oid=to_regprocedure(dependency.signature)))<>1 THEN RAISE EXCEPTION 'captured_display_writer_parent_drift';END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE(ns.nspname,p.proname)IN(('floor_private','tracker_roster_seat_token_v1'),('public','get_tracker_roster_snapshot_v1'),('floor_private','preserve_tournament_seat_display_v1')))OR EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.tournament_seats'::regclass AND tgname='trg_tournament_seat_display_preserve_v1')THEN RAISE EXCEPTION 'captured_display_writer_parent_collision';END IF;
END $admit$;
-- BEGIN EXACT MISSING DISPLAY INSTALLER
CREATE FUNCTION floor_private.tracker_roster_seat_token_v1(p_session uuid,p_seat integer)
RETURNS text LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path='' AS $$
 SELECT COALESCE((SELECT md5(jsonb_build_object('seat',to_jsonb(s),'seat_xmin',s.xmin::text,
   'entry',to_jsonb(e),'entry_xmin',e.xmin::text,'chips',to_jsonb(cc),'chips_xmin',cc.xmin::text)::text)
 FROM public.tournament_seats s
 LEFT JOIN public.tournament_entries e ON e.id=s.entry_id
 LEFT JOIN public.tournament_chip_counts cc ON cc.tournament_id=s.tournament_id
   AND cc.player_id=s.player_id AND cc.entry_number=s.entry_number
 WHERE s.table_session_id=p_session AND s.seat_number=p_seat AND s.is_active),'empty');
$$;
REVOKE ALL ON FUNCTION floor_private.tracker_roster_seat_token_v1(uuid,integer) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.get_tracker_roster_snapshot_v1(p_tournament_id uuid,p_tournament_table_id uuid,p_table_session_id uuid,p_expected_epoch bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid(); c public.tournaments%ROWTYPE; t public.tournament_tables%ROWTYPE; s public.table_sessions%ROWTYPE; rows jsonb;
BEGIN
 SELECT * INTO c FROM public.tournaments WHERE id=p_tournament_id FOR SHARE;
 IF a IS NULL OR c.id IS NULL OR NOT (public.is_club_tracker(a,c.club_id) OR public.is_club_floor(a,c.club_id)) THEN
  RETURN jsonb_build_object('ok',false,'error','actor_not_authorized'); END IF;
 SELECT * INTO t FROM public.tournament_tables WHERE id=p_tournament_table_id;
 PERFORM 1 FROM public.game_tables WHERE id=t.game_table_id AND club_id=c.club_id FOR SHARE;
 SELECT * INTO s FROM public.table_sessions WHERE id=p_table_session_id FOR SHARE;
 SELECT * INTO t FROM public.tournament_tables WHERE id=p_tournament_table_id FOR SHARE;
 IF t.tournament_id IS DISTINCT FROM c.id OR t.table_session_id IS DISTINCT FROM s.id OR s.id IS NULL
  OR t.status IS DISTINCT FROM 'active' OR s.closed_at IS NOT NULL OR s.club_id IS DISTINCT FROM c.club_id
  OR s.tournament_id IS DISTINCT FROM c.id OR s.game_table_id IS DISTINCT FROM t.game_table_id
  OR s.control_epoch IS DISTINCT FROM p_expected_epoch THEN RETURN jsonb_build_object('ok',false,'error','STALE_STATE'); END IF;
 PERFORM 1 FROM public.tournament_seats q WHERE q.table_session_id=s.id AND q.is_active ORDER BY q.id FOR SHARE;
 PERFORM 1 FROM public.tournament_entries e JOIN public.tournament_seats q ON q.entry_id=e.id
  WHERE q.table_session_id=s.id AND q.is_active ORDER BY e.id FOR SHARE OF e;
 PERFORM 1 FROM public.tournament_chip_counts cc JOIN public.tournament_seats q
  ON cc.tournament_id=q.tournament_id AND cc.player_id=q.player_id AND cc.entry_number=q.entry_number
  WHERE q.table_session_id=s.id AND q.is_active ORDER BY cc.player_id,cc.entry_number FOR SHARE OF cc;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('seat_number',n,'seat',to_jsonb(q),
  'token',floor_private.tracker_roster_seat_token_v1(s.id,n)) ORDER BY n),'[]'::jsonb) INTO rows
 FROM generate_series(1,t.max_seats) n LEFT JOIN public.tournament_seats q
  ON q.table_session_id=s.id AND q.seat_number=n AND q.is_active;
 RETURN jsonb_build_object('ok',true,'tournament_table_id',t.id,'table_session_id',s.id,'control_epoch',s.control_epoch,'seats',rows);
END $$;
REVOKE ALL ON FUNCTION public.get_tracker_roster_snapshot_v1(uuid,uuid,uuid,bigint) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.get_tracker_roster_snapshot_v1(uuid,uuid,uuid,bigint) TO authenticated;
CREATE FUNCTION floor_private.preserve_tournament_seat_display_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE metadata jsonb;
BEGIN
 IF NEW.entry_id IS NOT NULL AND NULLIF(pg_catalog.btrim(NEW.player_name),'') IS NULL THEN
  metadata:=floor_private.tournament_entry_display_v1(
   NEW.entry_id,NEW.player_id,NEW.tournament_id,NEW.entry_number);
  IF NULLIF(pg_catalog.btrim(NEW.player_name),'') IS NULL THEN
   NEW.player_name:=COALESCE(metadata->>'player_name',NEW.player_name); END IF;
 END IF;
 RETURN NEW;
END $$;
ALTER FUNCTION floor_private.preserve_tournament_seat_display_v1() OWNER TO postgres;
REVOKE ALL ON FUNCTION floor_private.preserve_tournament_seat_display_v1()
 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_tournament_seat_display_preserve_v1
 BEFORE INSERT ON public.tournament_seats FOR EACH ROW
 EXECUTE FUNCTION floor_private.preserve_tournament_seat_display_v1();
DO $readers$
DECLARE r record; fn regprocedure; definition text; rewritten text; proc pg_proc%ROWTYPE;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('public.move_player_seat_v2(uuid,uuid,integer,bigint,bigint,uuid)',
   'f324438898630a3cab8df1cbdd152615',
   $old$      assigned_by,
      assigned_at
    ) VALUES ($old$,
   $new$      assigned_by,
      assigned_at, player_name, avatar_url
    ) VALUES ($new$,
   $old$      pg_catalog.now()
    )
    RETURNING id INTO v_new_seat_id;$old$,
   $new$      pg_catalog.now(), v_source_seat.player_name, v_source_seat.avatar_url
    )
    RETURNING id INTO v_new_seat_id;$new$),
  ('floor_private.floor_apply_tracker_moves_after_hand_v1()',
   '94615bcb3783bb495dd5e1810de12415',
   $old$        is_active, entry_id, status, assigned_by, assigned_at
      ) VALUES ($old$,
   $new$        is_active, entry_id, status, assigned_by, assigned_at, player_name, avatar_url
      ) VALUES ($new$,
   $old$        true, v_entry.id, 'active', v_move.requested_by, pg_catalog.now()
      ) RETURNING id INTO v_new_seat_id;$old$,
   $new$        true, v_entry.id, 'active', v_move.requested_by, pg_catalog.now(), v_seat.player_name, v_seat.avatar_url
      ) RETURNING id INTO v_new_seat_id;$new$),
  ('public.floor_break_table_v5(uuid,bigint,uuid,text,text)',
   'b644180a63e5f5d095b95e13666b305d',
   $old$        seat_number, chip_count, is_active, entry_id, status, assigned_by, assigned_at
      ) VALUES ($old$,
   $new$        seat_number, chip_count, is_active, entry_id, status, assigned_by, assigned_at, player_name, avatar_url
      ) VALUES ($new$,
   $old$        'active', v_actor, pg_catalog.now())
      RETURNING id INTO v_new_seat_id;$old$,
   $new$        'active', v_actor, pg_catalog.now(),
        (SELECT source.player_name FROM public.tournament_seats source WHERE source.id=v_row.source_seat_id),
        (SELECT source.avatar_url FROM public.tournament_seats source WHERE source.id=v_row.source_seat_id))
      RETURNING id INTO v_new_seat_id;$new$),
  ('public.get_floor_tournament_table_roster_v3(uuid)',
   '7e21849a9d5525b64b5910d08acb772e',
   $old$NULLIF(pg_catalog.btrim(seat_row.player_name), ''),$old$,
   $new$NULLIF(pg_catalog.btrim(seat_row.player_name), ''),
            floor_private.tournament_entry_display_v1(seat_row.entry_id,seat_row.player_id,seat_row.tournament_id,seat_row.entry_number)->>'player_name',$new$,
   NULL,NULL),
  ('public.get_floor_tournament_table_roster_v5(uuid)',
   'b56f74560f48156fb6ee2f668b7ced27',
   $old$COALESCE(NULLIF(p.display_name, ''), NULLIF(s.player_name, ''), s.player_id::text)$old$,
   $new$COALESCE(NULLIF(p.display_name, ''), NULLIF(s.player_name, ''), floor_private.tournament_entry_display_v1(s.entry_id,s.player_id,s.tournament_id,s.entry_number)->>'player_name', s.player_id::text)$new$,
   NULL,NULL),
  ('floor_private.floor_break_plan_rows_v1(uuid,uuid)',
   'c65822e0ecaad44d23436f2059459bf8',
   $old$COALESCE(NULLIF(p.display_name, ''), NULLIF(s.player_name, ''), s.player_id::text)$old$,
   $new$COALESCE(NULLIF(p.display_name, ''), NULLIF(s.player_name, ''), floor_private.tournament_entry_display_v1(s.entry_id,s.player_id,s.tournament_id,s.entry_number)->>'player_name', s.player_id::text)$new$,
   NULL,NULL),
  ('floor_private.tournament_participation_v1(uuid)',
   '995b184cdb355082b73af4a75521c7ae',
   $old$(SELECT q.player_name FROM public.tournament_seats q
     WHERE q.entry_id=e.id ORDER BY q.is_active DESC,q.created_at DESC,q.id LIMIT 1)$old$,
   $new$(floor_private.tournament_entry_display_v1(e.id,e.player_id,e.tournament_id,e.entry_no)->>'player_name')$new$,
   $old$'player_name',s.player_name,'avatar_url',s.avatar_url$old$,
   $new$'player_name',COALESCE(NULLIF(pg_catalog.btrim(s.player_name),''),floor_private.tournament_entry_display_v1(s.entry_id,s.player_id,s.tournament_id,s.entry_number)->>'player_name',s.player_name),'avatar_url',s.avatar_url$new$),
  ('public.get_tracker_roster_snapshot_v1(uuid,uuid,uuid,bigint)',
   'de13e84ac47f4fb4638b40e0b21b3c37',
   $old$'seat',to_jsonb(q),$old$,
   $new$'seat',CASE WHEN q.id IS NULL THEN NULL ELSE to_jsonb(q)||jsonb_build_object('player_name',COALESCE(NULLIF(pg_catalog.btrim(q.player_name),''),floor_private.tournament_entry_display_v1(q.entry_id,q.player_id,q.tournament_id,q.entry_number)->>'player_name',q.player_name)) END,$new$,
   NULL,NULL)
 ) changes(signature,expected_md5,old_text,new_text,old_text_2,new_text_2)
 LOOP
  fn:=to_regprocedure(r.signature);
  SELECT * INTO proc FROM pg_proc WHERE oid=fn;
  IF r.signature IN ('public.get_floor_tournament_table_roster_v5(uuid)','floor_private.tournament_participation_v1(uuid)') THEN
   IF (r.signature='public.get_floor_tournament_table_roster_v5(uuid)'AND md5(replace(proc.prosrc,chr(13),''))='eb9f0a1a53ade72c1602fa401fa5a954')
    OR(r.signature='floor_private.tournament_participation_v1(uuid)'AND md5(replace(proc.prosrc,chr(13),''))='b9624adaa8d7bb35713917486c40fe67')THEN CONTINUE;
   ELSE RAISE EXCEPTION 'captured_display_already_current_reader_drift';END IF;
  END IF;
  IF fn IS NULL OR md5(replace(proc.prosrc,E'\r','')) IS DISTINCT FROM r.expected_md5
   OR pg_get_userbyid(proc.proowner)<>'postgres' OR NOT proc.prosecdef
   OR proc.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] THEN
   RAISE EXCEPTION 'seat_display_reader_drift: %',r.signature; END IF;
  definition:=replace(pg_get_functiondef(fn),E'\r','');
  IF length(definition)-length(replace(definition,r.old_text,''))<>length(r.old_text) THEN
   RAISE EXCEPTION 'seat_display_reader_patch_not_unique: %',r.signature; END IF;
  rewritten:=replace(definition,r.old_text,r.new_text);
  IF r.old_text_2 IS NOT NULL THEN
   IF length(rewritten)-length(replace(rewritten,r.old_text_2,''))<>length(r.old_text_2) THEN
    RAISE EXCEPTION 'seat_display_reader_second_patch_not_unique: %',r.signature; END IF;
   rewritten:=replace(rewritten,r.old_text_2,r.new_text_2);
  END IF;
  EXECUTE rewritten;
 END LOOP;
END;
$readers$;
-- END EXACT MISSING DISPLAY INSTALLER
COMMIT;
