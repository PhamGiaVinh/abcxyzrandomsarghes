-- Pending CRITICAL. Requires 20261223004106. Preserve immutable receipts and grants.
-- Floor can open an available numbered tournament table while legacy status is inactive.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $patch$
DECLARE
 f regprocedure := 'public.fnb_session_guest_create_order(text,smallint,text,text,jsonb,text,text)'::regprocedure;
 def text := pg_get_functiondef(f);
 prior text := $anchor$g.status='active'$anchor$;
 replacement text := $anchor$(g.status='active' OR (g.status='inactive' AND g.operational_status='available' AND g.table_type='tournament' AND s.session_type='tournament'))$anchor$;
BEGIN
 IF NOT EXISTS (SELECT FROM pg_proc WHERE oid=f AND prosecdef
   AND md5(replace(prosrc,chr(13),''))='bf9823ccc7db4a299749565a1e35f4cf')
   OR length(def)-length(replace(def,prior,''))<>length(prior)
 THEN RAISE EXCEPTION 'fnb_tournament_link_parent_drift'; END IF;
 EXECUTE replace(def,prior,replacement);
 IF NOT EXISTS (SELECT FROM pg_proc WHERE oid=f AND prosecdef
   AND md5(replace(prosrc,chr(13),''))='fadffc1789bec8e8b48ef697dfd23c5d')
 THEN RAISE EXCEPTION 'fnb_tournament_link_result_drift'; END IF;
END $patch$;
COMMIT;
