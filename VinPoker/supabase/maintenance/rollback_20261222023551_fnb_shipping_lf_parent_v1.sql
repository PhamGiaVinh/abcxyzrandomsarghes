-- Before use only. Roll back dependent changes first. Retain any refund history.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $undo$
DECLARE
 f regprocedure:='public.fnb_mark_shipped(uuid,uuid)'::regprocedure;
 saved floor_private.fnb_shipping_release_backup235%ROWTYPE;
BEGIN
 SELECT * INTO STRICT saved FROM floor_private.fnb_shipping_release_backup235 WHERE id;
 IF md5(saved.saved_definition) IS DISTINCT FROM '9bb6e7dd50628647ea95e1dcb131b3c4'
 OR saved.old_md5 IS DISTINCT FROM '5ca4645e72cb68e81b226bc2de8828af'
 OR (SELECT md5(replace(prosrc,chr(13),'')) FROM pg_proc WHERE oid=f) IS DISTINCT FROM '31b85897c490845913ab864bdfd5320c'
 THEN RAISE EXCEPTION 'unexpected_shipping_revision'; END IF;
 EXECUTE saved.saved_definition;
 IF NOT EXISTS (SELECT FROM pg_proc WHERE oid=f AND md5(prosrc)=saved.old_md5
 AND pg_get_userbyid(proowner)=saved.owner_name AND proacl IS NOT DISTINCT FROM saved.saved_acl
 AND proconfig IS NOT DISTINCT FROM saved.saved_config AND pg_get_functiondef(oid)=saved.saved_definition)
 THEN RAISE EXCEPTION 'shipping_restore_failed'; END IF;
END $undo$;
DROP TABLE floor_private.fnb_shipping_release_backup235;
COMMIT;