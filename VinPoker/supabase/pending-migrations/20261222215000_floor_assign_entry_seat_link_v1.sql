-- Pending only. Requires the core after the qualified-final reseat patch (144).
-- No backfill. Roll back via a reviewed forward migration restoring the pinned
-- pre-apply function definition only. Preserve all seats, entries and receipts.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';

DO $patch$
DECLARE
  target regprocedure := 'public.floor_assign_entry_to_seat(uuid,uuid,integer,bigint,uuid)'::regprocedure;
  original text;
  prior_acl aclitem[];
  needle text := $old$    SET status = 'seated',
        seated_at = COALESCE(seated_at, pg_catalog.now()),$old$;
  replacement text := $new$    SET status = 'seated',
        table_id = v_game_table_id,
        seat_id = v_seat_id,
        seat_number = p_seat_number,
        seated_at = COALESCE(seated_at, pg_catalog.now()),$new$;
BEGIN
  SELECT replace(pg_get_functiondef(oid), chr(13), ''), proacl
  INTO original, prior_acl
  FROM pg_proc
  WHERE oid = target AND current_user = 'postgres'
    AND pg_get_userbyid(proowner) = 'postgres' AND prosecdef
    AND proconfig = ARRAY['search_path=""']::text[]
    AND md5(replace(prosrc, chr(13), '')) = 'b70dd01c69d39c58ba2aeaa307e09484';
  IF NOT FOUND OR length(original) - length(replace(original, needle, '')) <> length(needle) THEN
    RAISE EXCEPTION 'floor_assign_entry_seat_link_dependency_drift';
  END IF;
  EXECUTE replace(original, needle, replacement);
  IF (SELECT proacl FROM pg_proc WHERE oid = target) IS DISTINCT FROM prior_acl THEN
    RAISE EXCEPTION 'floor_assign_entry_seat_link_acl_drift';
  END IF;
END $patch$;
COMMIT;
