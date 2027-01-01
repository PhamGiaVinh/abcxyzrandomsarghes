-- Disable support writes before rollback. Restore 4860 before reverting its guards.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $patch$
DECLARE
 sig constant text:='public.booking_support_act_v1(uuid,uuid,bigint,text,uuid,uuid,text)';
 needle constant text:=$old$IF p_revision<>n THEN RAISE serialization_failure USING MESSAGE='booking_changed'; END IF;$old$;
 replacement constant text:=$new$IF p_revision<>n THEN
  RAISE SQLSTATE 'PGRST' USING
   MESSAGE='{"code":"40001","message":"booking_changed","details":null,"hint":null}',
   DETAIL='{"status":409,"headers":{}}';
 END IF;$new$;
 src text;
BEGIN
 SELECT installed INTO STRICT src FROM private.booking_guards_4860 WHERE signature=sig;
 IF pg_get_functiondef(sig::regprocedure) IS DISTINCT FROM replace(src,needle,replacement)
 OR (length(src)-length(replace(src,needle,'')))<>length(needle)
 THEN RAISE EXCEPTION 'booking_conflict_drift'; END IF;
 EXECUTE src;
END $patch$;
COMMIT;
