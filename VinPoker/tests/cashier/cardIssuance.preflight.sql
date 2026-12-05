-- READ ONLY. Run as the intended migration creator against the exact target.
-- This checks the local contract, NOT release approval, backup or live version mapping.
-- Any existing candidate object requires catalog/drift review; never overwrite it.
WITH required(schema_name,table_name,column_name,type_name) AS (VALUES
  ('public','club_members','id','uuid'),('public','club_members','club_id','uuid'),
  ('public','club_members','full_name','text'),('public','club_members','member_card_id','text'),
  ('public','club_members','player_user_id','uuid'),('public','clubs','id','uuid'),
  ('auth','sessions','id','uuid'),('auth','sessions','user_id','uuid'),
  ('auth','sessions','not_after','timestamptz'),('auth','users','id','uuid'),
  ('auth','users','deleted_at','timestamptz'),('auth','users','banned_until','timestamptz'),
  ('auth','users','is_anonymous','bool')
), missing AS (
 SELECT r.* FROM required r LEFT JOIN information_schema.columns c
  ON c.table_schema=r.schema_name AND c.table_name=r.table_name AND c.column_name=r.column_name
 WHERE c.udt_name IS DISTINCT FROM r.type_name
), candidates AS (
 SELECT p.proname,pg_get_function_identity_arguments(p.oid) AS arguments
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.proname IN (
 '_member_card_issuance_actor_v1','request_member_card_issuance_v1',
 'get_member_card_issuance_v1','list_member_card_issuances_v1','cancel_member_card_issuance_v1')
)
SELECT jsonb_build_object(
 'database',current_database(),'creator',current_user,
 'coreColumnsCompatible',NOT EXISTS(SELECT 1 FROM missing),
 'missingOrChangedColumns',coalesce((SELECT jsonb_agg(to_jsonb(m)) FROM missing m),'[]'::jsonb),
 'cashierHelperPresent',to_regprocedure('public.is_club_cashier(uuid,uuid)') IS NOT NULL,
 'roleHelperPresent',to_regprocedure('public.has_role(uuid,public.app_role)') IS NOT NULL,
 'creatorCanReadAuth',has_table_privilege(current_user,'auth.sessions','SELECT') AND has_table_privilege(current_user,'auth.users','SELECT'),
 'creatorCanCreatePublic',has_schema_privilege(current_user,'public','CREATE'),
 'candidateObjectsAbsent',to_regclass('public.member_card_issuance_requests') IS NULL AND NOT EXISTS(SELECT 1 FROM candidates),
 'existingCandidateFunctions',coalesce((SELECT jsonb_agg(to_jsonb(c)) FROM candidates c),'[]'::jsonb),
 'migrationLedgerPresent',to_regclass('supabase_migrations.schema_migrations') IS NOT NULL,
 'manualReleaseChecks',jsonb_build_array('exact live version/name mapping','promotion order and reviewed SHA','independent critical review','fresh restorable recovery point','exact owner approval','post-apply and frontend receipt checks')
);
