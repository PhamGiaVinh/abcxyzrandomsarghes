-- CLI scaffold:20261201121415; reserved forward381 after observed380.
-- Read-only recovery for a committed legacy bust whose transport ACK was lost.
-- The existing writer, chips, bust ordering and payouts are unchanged.
-- ROLLBACK: after disabling this reader's frontend consumer and verifying exact
-- body/owner/ACL, DROP FUNCTION public.get_floor_bust_receipt_v1(uuid,uuid,uuid,uuid,jsonb).
-- Production application/rollback requires the reviewed release runbook and GO.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $guard$
DECLARE p record;
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'floor381_wrong_operator';END IF;
 SELECT f.*,l.lanname,r.rolname INTO p FROM pg_proc f
 JOIN pg_language l ON l.oid=f.prolang JOIN pg_roles r ON r.oid=f.proowner
 WHERE f.oid=to_regprocedure('public.get_floor_bust_receipt_v1(uuid,uuid,uuid,uuid,jsonb)');
 IF FOUND AND (md5(replace(p.prosrc,chr(13),''))<>'e27ff9c5337ee307b62a388eecc87e41'
  OR p.lanname<>'plpgsql' OR p.rolname<>'postgres' OR NOT p.prosecdef OR p.provolatile<>'s'
  OR p.prorettype<>'jsonb'::regtype OR p.proretset OR p.proisstrict OR p.proleakproof
  OR p.proparallel<>'u' OR p.pronargdefaults<>0
  OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[]
  OR ARRAY(SELECT value::text FROM unnest(p.proacl) value ORDER BY value::text)
    IS DISTINCT FROM ARRAY['authenticated=X/postgres','postgres=X/postgres']::text[])
 THEN RAISE EXCEPTION 'floor381_existing_function_drift';END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.get_floor_bust_receipt_v1(
 p_tournament_id uuid,p_expected_actor_id uuid,p_request_id uuid,
 p_expected_table_session_id uuid,p_expected_intent jsonb
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();club uuid;entry uuid;stored record;
BEGIN
 IF actor IS NULL OR actor IS DISTINCT FROM p_expected_actor_id THEN
  RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');
 END IF;
 SELECT t.club_id INTO club FROM public.tournaments t
 WHERE t.id=p_tournament_id AND t.deleted_at IS NULL;
 IF NOT FOUND OR NOT floor_private.floor_table_v3_actor_is_tournament_operator(actor,club) THEN
  RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');
 END IF;
 IF p_request_id IS NULL OR p_expected_table_session_id IS NULL
  OR jsonb_typeof(p_expected_intent) IS DISTINCT FROM 'object'
  OR coalesce(p_expected_intent->>'entry_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 THEN RETURN jsonb_build_object('ok',false,'error','invalid_request');END IF;
 entry:=(p_expected_intent->>'entry_id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM public.tournament_entries e WHERE e.id=entry AND e.tournament_id=p_tournament_id) THEN
  RETURN jsonb_build_object('ok',true,'status','not_found');
 END IF;
 SELECT * INTO stored FROM floor_private.floor_table_v3_existing_receipt(actor,'floor_bust_player_v3',p_request_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',true,'status','not_found');END IF;
 IF stored.request_fingerprint::jsonb IS DISTINCT FROM p_expected_intent THEN
  RETURN jsonb_build_object('ok',false,'error','IDEMPOTENCY_CONFLICT');
 END IF;
 IF stored.result->>'entry_id' IS DISTINCT FROM entry::text
  OR stored.result->>'table_session_id' IS DISTINCT FROM p_expected_table_session_id::text
  OR stored.result->'ok' IS DISTINCT FROM 'true'::jsonb
  OR stored.result->'payout_applied' IS DISTINCT FROM 'false'::jsonb
 THEN RETURN jsonb_build_object('ok',false,'error','receipt_identity_mismatch');END IF;
 RETURN jsonb_build_object('ok',true,'status','found','actor_id',actor,'tournament_id',p_tournament_id,
  'request_id',p_request_id,'receipt',stored.result);
END
$function$;
ALTER FUNCTION public.get_floor_bust_receipt_v1(uuid,uuid,uuid,uuid,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_floor_bust_receipt_v1(uuid,uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.get_floor_bust_receipt_v1(uuid,uuid,uuid,uuid,jsonb) TO authenticated;
DO $verify$
DECLARE permissions text[];
BEGIN
 SELECT ARRAY(SELECT value::text FROM unnest(p.proacl) value ORDER BY value::text)
 INTO permissions FROM pg_proc p
 WHERE p.oid='public.get_floor_bust_receipt_v1(uuid,uuid,uuid,uuid,jsonb)'::regprocedure;
 IF permissions IS DISTINCT FROM ARRAY['authenticated=X/postgres','postgres=X/postgres']::text[] THEN
  RAISE EXCEPTION 'floor381_result_acl_drift';
 END IF;
END $verify$;
COMMIT;
