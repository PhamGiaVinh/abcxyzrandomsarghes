-- Additive shared per-point copy/routing configuration. No printer dispatch,
-- payment/stock mutation or physical-paper claim. Pending exact release approval.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='20s';
DO $guard$ BEGIN
 IF current_user<>'postgres' OR (SELECT nspowner FROM pg_namespace WHERE nspname='floor_private') IS DISTINCT FROM 'postgres'::regrole
 OR to_regclass('floor_private.fnb_print_configs_v1') IS NOT NULL
 OR to_regclass('floor_private.fnb_print_config_events_v1') IS NOT NULL
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE
  (n.nspname='public' AND p.proname IN('fnb_get_print_config_v1','fnb_save_print_config_v1'))
  OR(n.nspname='floor_private' AND p.proname IN('fnb_print_copies_valid_v1','fnb_print_config_event_immutable_v1')))
 THEN RAISE EXCEPTION 'fnb_print_config_namespace_or_owner_drift';END IF;
END $guard$;

CREATE FUNCTION floor_private.fnb_print_copies_valid_v1(p_copies jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $fn$
DECLARE item jsonb;number integer:=0;
BEGIN
 IF p_copies IS NULL OR jsonb_typeof(p_copies)<>'array' THEN RETURN false;END IF;
 IF jsonb_array_length(p_copies) NOT BETWEEN 1 AND 4 THEN RETURN false;END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_copies) LOOP
  number:=number+1;
  IF jsonb_typeof(item)<>'object' THEN RETURN false;END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(item))<>4
   OR NOT(item ?& ARRAY['number','name','destination','printer_label'])
   OR item->'number' IS DISTINCT FROM to_jsonb(number)
   OR jsonb_typeof(item->'name')<>'string' OR length(btrim(item->>'name')) NOT BETWEEN 1 AND 60
   OR jsonb_typeof(item->'destination')<>'string' OR length(btrim(item->>'destination')) NOT BETWEEN 1 AND 80
   OR NOT(item->'printer_label'='null'::jsonb OR (jsonb_typeof(item->'printer_label')='string'
    AND length(btrim(item->>'printer_label')) BETWEEN 1 AND 120))
  THEN RETURN false;END IF;
 END LOOP;
 RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION floor_private.fnb_print_copies_valid_v1(jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE floor_private.fnb_print_configs_v1(
 club_id uuid NOT NULL REFERENCES public.clubs(id),point text NOT NULL CHECK(length(btrim(point)) BETWEEN 1 AND 64 AND point=btrim(point)),
 revision bigint NOT NULL CHECK(revision>0),copies jsonb NOT NULL CHECK(floor_private.fnb_print_copies_valid_v1(copies)),
 updated_by uuid NOT NULL,updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(club_id,point)
);
CREATE TABLE floor_private.fnb_print_config_events_v1(
 club_id uuid NOT NULL REFERENCES public.clubs(id),point text NOT NULL,revision bigint NOT NULL CHECK(revision>0),
 copies jsonb NOT NULL CHECK(floor_private.fnb_print_copies_valid_v1(copies)),actor_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(club_id,point,revision)
);
ALTER TABLE floor_private.fnb_print_configs_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE floor_private.fnb_print_config_events_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON floor_private.fnb_print_configs_v1,floor_private.fnb_print_config_events_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION floor_private.fnb_print_config_event_immutable_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $fn$
BEGIN RAISE EXCEPTION 'fnb_print_config_event_immutable' USING ERRCODE='55000';END $fn$;
REVOKE ALL ON FUNCTION floor_private.fnb_print_config_event_immutable_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER fnb_print_config_event_immutable_v1 BEFORE UPDATE OR DELETE ON floor_private.fnb_print_config_events_v1
 FOR EACH ROW EXECUTE FUNCTION floor_private.fnb_print_config_event_immutable_v1();

CREATE FUNCTION public.fnb_get_print_config_v1(p_club_id uuid,p_point text,p_expected_actor uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE actor uuid:=auth.uid();owner boolean;config floor_private.fnb_print_configs_v1%ROWTYPE;
BEGIN
 IF actor IS NULL OR actor IS DISTINCT FROM p_expected_actor THEN RAISE EXCEPTION 'fnb_print_actor_mismatch' USING ERRCODE='42501';END IF;
 owner:=public.is_club_owner(actor,p_club_id);
 IF NOT(owner OR public.is_club_fnb_kind(actor,p_club_id,'cashier')) THEN RAISE EXCEPTION 'fnb_print_forbidden' USING ERRCODE='42501';END IF;
 IF p_point IS NULL OR p_point<>btrim(p_point) OR length(p_point) NOT BETWEEN 1 AND 64 THEN
  RAISE EXCEPTION 'fnb_print_point_invalid' USING ERRCODE='22023';END IF;
 SELECT * INTO config FROM floor_private.fnb_print_configs_v1 WHERE club_id=p_club_id AND point=p_point;
 RETURN jsonb_build_object('club_id',p_club_id,'point',p_point,'actor_id',actor,'can_configure',owner,
  'revision',coalesce(config.revision,0),'copies',coalesce(config.copies,'[]'::jsonb),
  'updated_at',config.updated_at,'updated_by',config.updated_by);
END $fn$;

CREATE FUNCTION public.fnb_save_print_config_v1(p_club_id uuid,p_point text,p_expected_actor uuid,p_expected_revision bigint,p_copies jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE actor uuid:=auth.uid();current_revision bigint;next_revision bigint;changed_at timestamptz;
BEGIN
 IF actor IS NULL OR actor IS DISTINCT FROM p_expected_actor THEN RAISE EXCEPTION 'fnb_print_actor_mismatch' USING ERRCODE='42501';END IF;
 IF NOT public.is_club_owner(actor,p_club_id) THEN RAISE EXCEPTION 'fnb_print_forbidden' USING ERRCODE='42501';END IF;
 IF p_point IS NULL OR p_point<>btrim(p_point) OR length(p_point) NOT BETWEEN 1 AND 64
  OR p_expected_revision IS NULL OR p_expected_revision<0 OR NOT floor_private.fnb_print_copies_valid_v1(p_copies) THEN
  RAISE EXCEPTION 'fnb_print_config_invalid' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('fnb-print-config:'||p_club_id::text||':'||p_point,719));
 -- Authority may have changed while this request waited for the scope lock.
 IF NOT public.is_club_owner(actor,p_club_id) THEN RAISE EXCEPTION 'fnb_print_forbidden' USING ERRCODE='42501';END IF;
 SELECT revision INTO current_revision FROM floor_private.fnb_print_configs_v1 WHERE club_id=p_club_id AND point=p_point FOR UPDATE;
 IF coalesce(current_revision,0)<>p_expected_revision THEN
  RETURN jsonb_build_object('ok',false,'error','FNB_PRINT_CONFIG_REVISION_CONFLICT','revision',coalesce(current_revision,0));END IF;
 next_revision:=coalesce(current_revision,0)+1;changed_at:=clock_timestamp();
 INSERT INTO floor_private.fnb_print_configs_v1(club_id,point,revision,copies,updated_by,updated_at)
 VALUES(p_club_id,p_point,next_revision,p_copies,actor,changed_at)
 ON CONFLICT(club_id,point)DO UPDATE SET revision=EXCLUDED.revision,copies=EXCLUDED.copies,updated_by=EXCLUDED.updated_by,updated_at=EXCLUDED.updated_at;
 INSERT INTO floor_private.fnb_print_config_events_v1(club_id,point,revision,copies,actor_id,created_at)
 VALUES(p_club_id,p_point,next_revision,p_copies,actor,changed_at);
 RETURN jsonb_build_object('ok',true,'club_id',p_club_id,'point',p_point,'revision',next_revision,'copies',p_copies,'updated_at',changed_at);
END $fn$;
REVOKE ALL ON FUNCTION public.fnb_get_print_config_v1(uuid,text,uuid),public.fnb_save_print_config_v1(uuid,text,uuid,bigint,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fnb_get_print_config_v1(uuid,text,uuid),public.fnb_save_print_config_v1(uuid,text,uuid,bigint,jsonb) TO authenticated;
COMMIT;
