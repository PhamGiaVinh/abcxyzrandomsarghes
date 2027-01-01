-- CLI scaffold20261201163717; checked forward384 after383.
-- Owner CRM identity/attendance, isolated TEST preparation. No financial rewrite.
-- ROLLBACK: disable frontend flag and revoke resolver EXECUTE; retain merge
-- audit, arrival events, operation receipts and authorized historical reads.
-- Production apply/activation requires the final reviewed CRITICAL release GO.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $guard$
BEGIN
 IF current_user<>'postgres' OR to_regclass('floor_private.entry_arrivals_v1') IS NULL
  OR to_regclass('private.player_crm_merges_v1') IS NOT NULL
  OR to_regclass('private.player_crm_merges_v1_revision_seq') IS NOT NULL
  OR to_regprocedure('public.get_owner_player_crm_v1(uuid,text,integer,integer)') IS NOT NULL
  OR to_regprocedure('public.resolve_player_crm_merge_v1(uuid,uuid,jsonb,text)') IS NOT NULL
  OR to_regprocedure('private.player_crm_identity_rows_v1(uuid)') IS NOT NULL
  OR to_regprocedure('private.can_manage_player_crm_v1(uuid,uuid)') IS NOT NULL
  OR to_regprocedure('private.guard_player_crm_merge_immutable_v1()') IS NOT NULL
  OR has_table_privilege('authenticated','public.table_operation_receipts','SELECT')
  OR has_table_privilege('anon','public.table_operation_receipts','SELECT')
  OR EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='private' AND nspowner<>'postgres'::regrole)
  OR has_schema_privilege('authenticated','private','CREATE') OR has_schema_privilege('anon','private','CREATE')
 THEN RAISE EXCEPTION 'player_crm384_catalog_or_privilege_drift'; END IF;
END $guard$;

CREATE TABLE private.player_crm_merges_v1(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),revision bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
 club_id uuid NOT NULL REFERENCES public.clubs(id),
 source_key text NOT NULL CHECK(source_key~*'^(member|user):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
 target_key text NOT NULL CHECK(target_key~*'^(member|user):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
 source_name text NOT NULL,target_name text NOT NULL,source_hash text NOT NULL,target_hash text NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 3 AND 500),
 actor_id uuid NOT NULL,request_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(actor_id,request_id),CHECK(source_key<>target_key)
);
CREATE INDEX player_crm_merge_source_v1 ON private.player_crm_merges_v1(club_id,source_key);
CREATE INDEX player_crm_merge_target_v1 ON private.player_crm_merges_v1(club_id,target_key);
ALTER TABLE private.player_crm_merges_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.player_crm_merges_v1 FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON SEQUENCE private.player_crm_merges_v1_revision_seq FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.guard_player_crm_merge_immutable_v1() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'player_crm_merge_is_immutable' USING ERRCODE='23514';END $$;
CREATE TRIGGER player_crm_merge_immutable_v1 BEFORE UPDATE OR DELETE ON private.player_crm_merges_v1
 FOR EACH ROW EXECUTE FUNCTION private.guard_player_crm_merge_immutable_v1();
CREATE FUNCTION private.can_manage_player_crm_v1(p_actor uuid,p_club uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT p_actor IS NOT NULL AND p_club IS NOT NULL AND (
  EXISTS(SELECT 1 FROM public.clubs WHERE id=p_club AND owner_id=p_actor)
  OR public.has_role(p_actor,'super_admin'::public.app_role));
$$;

-- Identity keys are namespaced. Verified member/account bindings and audited
-- merges connect aliases without deleting or rewriting their source records.
-- UNION deduplicates graph visits, including transitive/cyclic identity links.
CREATE FUNCTION private.player_crm_identity_rows_v1(p_club uuid)
RETURNS TABLE(person_key text,display_name text,identity_hash text,identity_keys text[],aliases jsonb,
 registered_count bigint,played_entries bigint,played_flights bigint,played_parents bigint,unconfirmed_entries bigint)
LANGUAGE sql STABLE SET search_path='' AS $rows$
 WITH RECURSIVE raw_nodes(key,name,priority) AS (
  SELECT 'member:'||m.id,m.full_name,0 FROM public.club_members m WHERE m.club_id=p_club
  UNION ALL SELECT 'user:'||m.player_user_id,m.full_name,1 FROM public.club_members m WHERE m.club_id=p_club AND m.player_user_id IS NOT NULL
  UNION ALL SELECT 'user:'||r.player_id,coalesce(p.display_name,'Khách'),2
   FROM public.tournament_registrations r JOIN public.tournaments t ON t.id=r.tournament_id AND t.club_id=p_club
   LEFT JOIN public.profiles p ON p.user_id=r.player_id WHERE r.player_id IS NOT NULL
  UNION ALL SELECT CASE WHEN e.member_id IS NOT NULL THEN 'member:'||e.member_id ELSE 'user:'||e.player_id END,
   coalesce(m.full_name,p.display_name,'Khách'),3
   FROM public.tournament_entries e JOIN public.tournaments t ON t.id=e.tournament_id AND t.club_id=p_club
   LEFT JOIN public.club_members m ON m.id=e.member_id AND m.club_id=p_club LEFT JOIN public.profiles p ON p.user_id=e.player_id
  UNION ALL SELECT CASE WHEN a.member_id IS NOT NULL THEN 'member:'||a.member_id ELSE 'user:'||a.player_id END,
   coalesce(m.full_name,p.display_name,'Khách'),3 FROM floor_private.entry_arrivals_v1 a
   LEFT JOIN public.club_members m ON m.id=a.member_id AND m.club_id=p_club LEFT JOIN public.profiles p ON p.user_id=a.player_id WHERE a.club_id=p_club
  UNION ALL SELECT source_key,source_name,10 FROM private.player_crm_merges_v1 WHERE club_id=p_club
  UNION ALL SELECT target_key,target_name,10 FROM private.player_crm_merges_v1 WHERE club_id=p_club
 ),nodes AS (
  SELECT n.key,(array_agg(coalesce(nullif(n.name,''),'Khách') ORDER BY n.priority,n.name))[1] AS name
  FROM raw_nodes n WHERE n.key IS NOT NULL GROUP BY n.key
 ),links(a,b) AS (
  SELECT 'member:'||m.id,'user:'||m.player_user_id FROM public.club_members m WHERE m.club_id=p_club AND m.player_user_id IS NOT NULL
  UNION SELECT source_key,target_key FROM private.player_crm_merges_v1 WHERE club_id=p_club
 ),edges(a,b) AS (SELECT a,b FROM links UNION SELECT b,a FROM links),
 reach(origin,node) AS (
  SELECT n.key,n.key FROM nodes n UNION SELECT r.origin,e.b FROM reach r JOIN edges e ON e.a=r.node
 ),mapping AS (SELECT r.origin AS key,min(r.node) AS person_key FROM reach r GROUP BY r.origin),
 groups AS (
  SELECT m.person_key,array_agg(n.key ORDER BY n.key) AS identity_keys,
   md5(jsonb_agg(jsonb_build_array(n.key,n.name) ORDER BY n.key)::text) AS identity_hash,
   jsonb_agg(jsonb_build_object('key',n.key,'name',n.name) ORDER BY n.key) FILTER(WHERE left(n.key,7)='member:' OR NOT EXISTS(
    SELECT 1 FROM public.club_members cm WHERE cm.club_id=p_club AND cm.player_user_id=CASE WHEN left(n.key,5)='user:' THEN substring(n.key FROM 6)::uuid END)) AS aliases
  FROM mapping m JOIN nodes n ON n.key=m.key GROUP BY m.person_key
 ),registration_counts AS (
  SELECT m.person_key,count(*) AS n FROM public.tournament_registrations r JOIN public.tournaments t ON t.id=r.tournament_id AND t.club_id=p_club
  JOIN mapping m ON m.key='user:'||r.player_id GROUP BY m.person_key
 ),played_counts AS (
  SELECT m.person_key,count(*) AS entries,count(DISTINCT a.tournament_id) FILTER(WHERE a.event_id IS NULL OR a.phase='flight') AS flights,
   count(DISTINCT CASE WHEN a.event_id IS NULL THEN 'tour:'||a.tournament_id ELSE 'event:'||a.event_id END) AS parents
  FROM floor_private.entry_arrivals_v1 a JOIN mapping m ON m.key=CASE WHEN a.member_id IS NOT NULL THEN 'member:'||a.member_id ELSE 'user:'||a.player_id END
  WHERE a.club_id=p_club GROUP BY m.person_key
 ),unconfirmed_counts AS (
  SELECT m.person_key,count(*) AS n FROM public.tournament_entries e JOIN public.tournaments t ON t.id=e.tournament_id AND t.club_id=p_club
  JOIN mapping m ON m.key=CASE WHEN e.member_id IS NOT NULL THEN 'member:'||e.member_id ELSE 'user:'||e.player_id END
  WHERE NOT EXISTS(SELECT 1 FROM floor_private.entry_arrivals_v1 a WHERE a.entry_id=e.id AND a.club_id=p_club) GROUP BY m.person_key
 )
 SELECT g.person_key,coalesce((SELECT n.name FROM private.player_crm_merges_v1 e JOIN mapping m ON m.key=e.source_key
   JOIN nodes n ON n.key=e.target_key WHERE e.club_id=p_club AND m.person_key=g.person_key ORDER BY e.revision DESC LIMIT 1),
   (SELECT x->>'name' FROM jsonb_array_elements(g.aliases) x LIMIT 1)),
  g.identity_hash,g.identity_keys,coalesce(g.aliases,'[]'),coalesce(r.n,0),coalesce(p.entries,0),coalesce(p.flights,0),coalesce(p.parents,0),coalesce(u.n,0)
 FROM groups g LEFT JOIN registration_counts r ON r.person_key=g.person_key
 LEFT JOIN played_counts p ON p.person_key=g.person_key LEFT JOIN unconfirmed_counts u ON u.person_key=g.person_key;
$rows$;

CREATE FUNCTION public.get_owner_player_crm_v1(p_club_id uuid,p_query text DEFAULT '',p_offset integer DEFAULT 0,p_limit integer DEFAULT 25)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();clubs jsonb;result jsonb;observed_at timestamptz;
BEGIN
 IF actor IS NULL THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 IF p_offset IS NULL OR p_limit IS NULL OR p_offset NOT BETWEEN 0 AND 100000 OR p_limit NOT BETWEEN 1 AND 100 OR length(coalesce(p_query,''))>100 THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_request');END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name) ORDER BY c.name,c.id),'[]') INTO clubs
 FROM public.clubs c WHERE private.can_manage_player_crm_v1(actor,c.id);
 IF p_club_id IS NULL THEN RETURN jsonb_build_object('ok',true,'version',1,'club_id',NULL,'clubs',clubs,'people','[]'::jsonb,'merges','[]'::jsonb,'totals',NULL,'total_count',0,'as_of',clock_timestamp());END IF;
 IF NOT private.can_manage_player_crm_v1(actor,p_club_id) THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 observed_at:=clock_timestamp();
 WITH rows AS MATERIALIZED(SELECT * FROM private.player_crm_identity_rows_v1(p_club_id)),
 filtered AS(SELECT r.* FROM rows r WHERE coalesce(p_query,'')='' OR r.display_name ILIKE '%'||p_query||'%'
  OR EXISTS(SELECT 1 FROM jsonb_array_elements(r.aliases) a WHERE a->>'name' ILIKE '%'||p_query||'%'))
 SELECT jsonb_build_object('ok',true,'version',1,'club_id',p_club_id,'clubs',clubs,'as_of',observed_at,
  'totals',jsonb_build_object('played_people',(SELECT count(*) FROM rows WHERE played_entries>0),
   'played_entries',(SELECT count(*) FROM floor_private.entry_arrivals_v1 WHERE club_id=p_club_id),
   'played_flights',(SELECT count(DISTINCT tournament_id) FROM floor_private.entry_arrivals_v1 WHERE club_id=p_club_id AND(event_id IS NULL OR phase='flight')),
   'played_parents',(SELECT count(DISTINCT CASE WHEN event_id IS NULL THEN 'tour:'||tournament_id ELSE 'event:'||event_id END) FROM floor_private.entry_arrivals_v1 WHERE club_id=p_club_id),
   'registered_count',(SELECT coalesce(sum(registered_count),0) FROM rows),'unconfirmed_entries',(SELECT coalesce(sum(unconfirmed_entries),0) FROM rows)),
  'total_count',(SELECT count(*) FROM filtered),'people',(SELECT coalesce(jsonb_agg(to_jsonb(x)-'identity_keys'),'[]') FROM(
   SELECT * FROM filtered ORDER BY played_entries DESC,display_name,person_key OFFSET p_offset LIMIT p_limit)x),
  'merges',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]') FROM(SELECT id,source_name,target_name,reason,actor_id,created_at FROM private.player_crm_merges_v1
   WHERE club_id=p_club_id ORDER BY revision DESC LIMIT 10)x)) INTO result;
 -- The aggregate may have waited on a relation lock while ownership changed.
 IF NOT private.can_manage_player_crm_v1(actor,p_club_id) THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 RETURN result;
END $$;

CREATE FUNCTION public.resolve_player_crm_merge_v1(p_actor_id uuid,p_request_id uuid,p_intent jsonb,p_action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();club uuid;stored record;source record;target record;result jsonb;event private.player_crm_merges_v1%ROWTYPE;
BEGIN
 IF actor IS NULL OR actor IS DISTINCT FROM p_actor_id THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 IF p_request_id IS NULL OR p_action IS NULL OR p_action NOT IN('merge','read','cancel') OR jsonb_typeof(p_intent) IS DISTINCT FROM 'object' THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_request');END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_intent))<>6
  OR coalesce(p_intent->>'club_id','')!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  OR EXISTS(SELECT 1 FROM unnest(ARRAY['source_key','target_key']) k WHERE coalesce(p_intent->>k,'')!~*'^(member|user):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  OR EXISTS(SELECT 1 FROM unnest(ARRAY['source_hash','target_hash']) k WHERE coalesce(p_intent->>k,'')!~'^[0-9a-f]{32}$')
  OR p_intent->>'source_key'=p_intent->>'target_key' OR length(btrim(coalesce(p_intent->>'reason',''))) NOT BETWEEN 3 AND 500 THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_request');END IF;
 club:=(p_intent->>'club_id')::uuid;
 IF NOT private.can_manage_player_crm_v1(actor,club) THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 PERFORM floor_private.floor_table_v3_lock_receipt(actor,'player_crm_merge_v1',p_request_id);
 IF NOT private.can_manage_player_crm_v1(actor,club) THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 SELECT * INTO stored FROM floor_private.floor_table_v3_existing_receipt(actor,'player_crm_merge_v1',p_request_id);
 -- A receipt relation lock can outlive the authority checked after the advisory
 -- lock. Recheck after the actual lookup before returning an immutable proof.
 IF NOT private.can_manage_player_crm_v1(actor,club) THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 IF FOUND THEN
  IF stored.request_fingerprint IS DISTINCT FROM p_intent::text THEN RETURN jsonb_build_object('ok',false,'error','IDEMPOTENCY_CONFLICT');END IF;
  RETURN stored.result;
 END IF;
 result:=jsonb_build_object('ok',true,'actor_id',actor,'request_id',p_request_id,'intent',p_intent);
 IF p_action='read' THEN RETURN result||jsonb_build_object('status','not_found');END IF;
 IF p_action='cancel' THEN result:=result||jsonb_build_object('status','cancelled');
 ELSE
  PERFORM pg_advisory_xact_lock(hashtextextended('player_crm_merge_v1:'||club::text,0));
  IF NOT private.can_manage_player_crm_v1(actor,club) THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
  SELECT * INTO source FROM private.player_crm_identity_rows_v1(club) r WHERE p_intent->>'source_key'=ANY(r.identity_keys);
  SELECT * INTO target FROM private.player_crm_identity_rows_v1(club) r WHERE p_intent->>'target_key'=ANY(r.identity_keys);
  IF NOT private.can_manage_player_crm_v1(actor,club) THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
  IF source.person_key IS NULL OR target.person_key IS NULL OR source.person_key=target.person_key
   OR source.identity_hash IS DISTINCT FROM p_intent->>'source_hash' OR target.identity_hash IS DISTINCT FROM p_intent->>'target_hash' THEN
   result:=result||jsonb_build_object('status','rejected','error','merge_context_changed');
  ELSE
   INSERT INTO private.player_crm_merges_v1(club_id,source_key,target_key,source_name,target_name,source_hash,target_hash,reason,actor_id,request_id)
   VALUES(club,p_intent->>'source_key',p_intent->>'target_key',source.display_name,target.display_name,source.identity_hash,target.identity_hash,
    btrim(p_intent->>'reason'),actor,p_request_id) RETURNING * INTO event;
   result:=result||jsonb_build_object('status','merged','merge',jsonb_build_object('id',event.id,'club_id',club,
    'source_key',event.source_key,'target_key',event.target_key,'source_name',event.source_name,'target_name',event.target_name,'created_at',event.created_at));
  END IF;
 END IF;
 PERFORM floor_private.floor_table_v3_save_receipt(actor,'player_crm_merge_v1',p_request_id,p_intent::text,result);
 -- Inserts/receipt persistence can also wait. Roll back this function's work
 -- if authority was withdrawn during that wait, rather than return a proof.
 IF NOT private.can_manage_player_crm_v1(actor,club) THEN
  RAISE EXCEPTION 'player_crm_actor_revoked' USING ERRCODE='42501';
 END IF;
 RETURN result;
EXCEPTION WHEN insufficient_privilege THEN
 RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');
END $$;
REVOKE ALL ON FUNCTION private.can_manage_player_crm_v1(uuid,uuid),private.player_crm_identity_rows_v1(uuid),
 private.guard_player_crm_merge_immutable_v1() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.get_owner_player_crm_v1(uuid,text,integer,integer),public.resolve_player_crm_merge_v1(uuid,uuid,jsonb,text)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.get_owner_player_crm_v1(uuid,text,integer,integer),public.resolve_player_crm_merge_v1(uuid,uuid,jsonb,text) TO authenticated;
COMMIT;
