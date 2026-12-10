import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';

// Exact missing private dependencies, not a migration replay or permissive stub.
const output = process.argv[2];
assert.ok(output && isAbsolute(output), 'absolute disposable output required');
const restoreClockPre32 = process.argv[3] === '--restore-clock-pre32';
const restoreFloorV6 = process.argv[3] === '--restore-floor-v6-reader';
const restoreTvSummary = process.argv[3] === '--restore-tv-summary-reader';
const restoreModeBoundary = process.argv[3] === '--restore-mode-boundary';
const restoreTrackerReaders = process.argv[3] === '--restore-tracker-readers';
assert.ok(process.argv.length === 3 || (process.argv.length === 4 && (restoreClockPre32 || restoreFloorV6 || restoreTvSummary || restoreModeBoundary || restoreTrackerReaders)), 'unsupported dependency mode');
if (restoreTrackerReaders) {
  // The normal Tracker console needs both scoped readers after original75.
  // Keep all canonical predecessor, collision, caller and metadata checks.
  const files=[['20270128000076_tracker_hand_input_scoped_read_v1.sql','15ae40bf5e44c01d2f03d14090499f3687ca22e0d61da131962e1f17eba3de54'],['20270128000077_tracker_roster_scoped_read_v2.sql','9ac013f3a8be2cfd2d657f223b5182a3ebe48217e1a6df6b7eb5cad0120e6062']];
  const bodies=files.map(([file,hash])=>{const source=readFileSync(new URL('../../supabase/migrations/'+file,import.meta.url),'utf8').replaceAll('\r','');assert.equal(createHash('sha256').update(source).digest('hex'),hash,'canonical Tracker reader source drift');assert.equal((source.match(/^BEGIN;$/gm)||[]).length,1);assert.equal((source.match(/^COMMIT;$/gm)||[]).length,1);return source.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,'');});
  const sql=`BEGIN;
DO $$ BEGIN
 IF current_user<>'postgres' OR current_database()<>'postgres'
 OR current_setting('vinpoker.isolated_tracker_readers',true) IS DISTINCT FROM 'canonical76-77'
 OR NOT EXISTS(SELECT 1 FROM public.clubs WHERE id='a2000000-0000-4000-8000-000000000001' AND name='Cashier Edge TEST')
 OR to_regclass('ops_load_fixture_v1.schema_fence') IS NOT NULL
 THEN RAISE EXCEPTION 'isolated_tracker_readers_scope_required';END IF;
END $$;
${bodies.join('\n')}
NOTIFY pgrst,'reload schema';
COMMIT;`;
  writeFileSync(output,sql+'\n');process.exit(0);
}
if (restoreModeBoundary) {
  // Restore both canonical safe-boundary and tombstone guards, never just the
  // public writer. Keep every source49 predecessor check and trigger intact.
  const files=[['20270128000013_floor_mode_request_safe_boundary_v1.sql','b51c368af39a77998bde295d8577a048af0df3895811885f59c2d117c34b151d'],['20270128000049_floor_mode_tombstone_guard_v1.sql','eabbd6af0738a10d3a492b5e26c173b7e3c4fa3fc0c819ff4df2d06d433586a7']];
  const bodies=files.map(([file,hash])=>{const source=readFileSync(new URL('../../supabase/migrations/'+file,import.meta.url),'utf8').replaceAll('\r','');assert.equal(createHash('sha256').update(source).digest('hex'),hash,'canonical mode source drift');assert.equal((source.match(/^BEGIN;$/gm)||[]).length,1);assert.equal((source.match(/^COMMIT;$/gm)||[]).length,1);return source.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,'');});
  const tableStart=bodies[0].indexOf('CREATE TABLE floor_private.table_mode_requests_v1 ('),functionsStart=bodies[0].indexOf('CREATE FUNCTION floor_private.resolve_table_mode_request_v1(');
  assert(tableStart>=0&&functionsStart>tableStart,'canonical mode prefix boundary drift');
  assert.equal(createHash('sha256').update(bodies[0].slice(tableStart,functionsStart).trim()).digest('hex'),'ec5161591e98e6a71a4ee3cbca17e534cf02b2b56e24709604cd6a74a7aa8fda','registration mode prefix drift');
  const modeFunctions=bodies[0].slice(functionsStart);
  const modeTableCatalogQuery=String.raw`WITH target AS(SELECT * FROM pg_class WHERE oid=to_regclass('floor_private.table_mode_requests_v1')),doc AS(
 SELECT jsonb_build_object('kind',t.relkind,'persistence',t.relpersistence,'ownerPostgres',t.relowner='postgres'::regrole,
 'rls',t.relrowsecurity,'forceRls',t.relforcerowsecurity,'options',t.reloptions,'replicaIdentity',t.relreplident,
 'nonOwnerGrants',(SELECT count(*) FROM aclexplode(coalesce(t.relacl,acldefault('r',t.relowner)))a WHERE a.grantee<>t.relowner),
 'apiPrivileges',(SELECT jsonb_agg(jsonb_build_array(role,has_table_privilege(role,t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) ORDER BY role)FROM unnest(ARRAY['anon','authenticated','service_role'])role),
 'columns',(SELECT jsonb_agg(jsonb_build_array(a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid)) ORDER BY a.attnum)FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attrelid=t.oid AND a.attnum>0 AND NOT a.attisdropped),
 'constraints',(SELECT jsonb_agg(jsonb_build_array(c.conname,c.contype,c.condeferrable,c.condeferred,c.convalidated,pg_get_constraintdef(c.oid)) ORDER BY c.conname)FROM pg_constraint c WHERE c.conrelid=t.oid),
 'indexes',(SELECT jsonb_agg(jsonb_build_array(i.relname,x.indisvalid,x.indisready,x.indisunique,pg_get_indexdef(i.oid)) ORDER BY i.relname)FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid WHERE x.indrelid=t.oid),
 'policies',(SELECT count(*)FROM pg_policy p WHERE p.polrelid=t.oid),
 'userTriggers',(SELECT count(*)FROM pg_trigger g WHERE g.tgrelid=t.oid AND NOT g.tgisinternal)) AS metadata FROM target t)
 SELECT md5(metadata::text) FROM doc`;
  const sql=`BEGIN;SET LOCAL search_path='';SET LOCAL lock_timeout='5s';SET LOCAL statement_timeout='30s';
DO $$ DECLARE mode_catalog text;BEGIN
 RAISE NOTICE 'FLOOR_MODE_PREFLIGHT %',jsonb_build_object(
  'userIsPostgres',current_user='postgres','databaseIsPostgres',current_database()='postgres',
  'settingMatches',current_setting('vinpoker.isolated_mode_restore',true) IS NOT DISTINCT FROM 'canonical13-49',
  'clubMatches',EXISTS(SELECT 1 FROM public.clubs WHERE id='a2000000-0000-4000-8000-000000000001' AND name='Cashier Edge TEST'),
  'schemaFencePresent',to_regclass('ops_load_fixture_v1.schema_fence') IS NOT NULL,
  'modeTablePresent',to_regclass('floor_private.table_mode_requests_v1') IS NOT NULL,
  'retryCursorPresent',to_regclass('floor_private.table_mode_retry_cursor_v1') IS NOT NULL,
  'functions',(SELECT jsonb_agg(jsonb_build_object('signature',signature,'present',to_regprocedure(signature) IS NOT NULL,
   'bodyMd5',(SELECT md5(replace(prosrc,chr(13),'')) FROM pg_proc WHERE oid=to_regprocedure(signature)),
   'definitionMd5',(SELECT md5(replace(pg_get_functiondef(oid),chr(13),'')) FROM pg_proc WHERE oid=to_regprocedure(signature))))
   FROM unnest(ARRAY['public.floor_request_table_control_mode_v4(uuid,uuid,text,bigint,bigint,uuid)','public.floor_get_table_control_mode_request_v1(uuid,uuid)','public.floor_cancel_table_control_mode_request_v1(uuid,uuid,uuid)'])signature));
 IF current_user<>'postgres' OR current_database()<>'postgres'
 OR current_setting('vinpoker.isolated_mode_restore',true) IS DISTINCT FROM 'canonical13-49'
 OR NOT EXISTS(SELECT 1 FROM public.clubs WHERE id='a2000000-0000-4000-8000-000000000001' AND name='Cashier Edge TEST')
 OR to_regclass('ops_load_fixture_v1.schema_fence') IS NOT NULL
 OR to_regclass('floor_private.table_mode_requests_v1') IS NULL
 OR to_regclass('floor_private.table_mode_retry_cursor_v1') IS NOT NULL
 OR to_regprocedure('public.floor_request_table_control_mode_v4(uuid,uuid,text,bigint,bigint,uuid)') IS NOT NULL
 OR to_regprocedure('public.floor_get_table_control_mode_request_v1(uuid,uuid)') IS NOT NULL
 OR to_regprocedure('public.floor_cancel_table_control_mode_request_v1(uuid,uuid,uuid)') IS NOT NULL
 THEN RAISE EXCEPTION 'isolated_mode_restore_scope_or_collision';END IF;
 -- Current registration bootstrap owns the exact table-only prefix. Validate
 -- and retain it; never replay its CREATE TABLE or replace existing history.
 LOCK TABLE floor_private.table_mode_requests_v1 IN SHARE MODE;
 EXECUTE $mode_catalog$${modeTableCatalogQuery}$mode_catalog$ INTO mode_catalog;
 RAISE NOTICE 'FLOOR_MODE_TABLE_PREFLIGHT %',jsonb_build_object('catalogMd5',mode_catalog,'empty',NOT EXISTS(SELECT 1 FROM floor_private.table_mode_requests_v1));
 IF mode_catalog IS DISTINCT FROM '9fbf9938530e6af1362e7869c6159c14'
 OR EXISTS(SELECT 1 FROM floor_private.table_mode_requests_v1) THEN RAISE EXCEPTION 'isolated_mode_existing_table_preimage_drift';END IF;
END $$;
${modeFunctions}\n${bodies[1]}
DO $$ DECLARE signature text;BEGIN
 FOR signature IN SELECT unnest(ARRAY['public.floor_request_table_control_mode_v4(uuid,uuid,text,bigint,bigint,uuid)','public.floor_get_table_control_mode_request_v1(uuid,uuid)','public.floor_cancel_table_control_mode_request_v1(uuid,uuid,uuid)']) LOOP
  IF NOT has_function_privilege('authenticated',signature,'EXECUTE') OR has_function_privilege('anon',signature,'EXECUTE') OR has_function_privilege('service_role',signature,'EXECUTE') THEN RAISE EXCEPTION 'isolated_mode_restore_acl_drift';END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('trg_mode_before_new_hand_v1','trg_mode_after_hand_v1','trg_mode_after_moves_v1','trg_mode_after_correction_v1','trg_mode_after_alert_v1','trg_mode_after_session_v1','trg_mode_tournament_lifecycle_v1'))<>7
 OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='floor_private.table_mode_requests_v1'::regclass)
 OR has_function_privilege('service_role','floor_private.resolve_pending_table_modes_v1(integer)','EXECUTE') THEN RAISE EXCEPTION 'isolated_mode_restore_guard_drift';END IF;
END $$;COMMIT;`;
  writeFileSync(output,sql+'\n');process.exit(0);
}
if (restoreTvSummary) {
  const source31=readFileSync(new URL('../../supabase/migrations/20270128000031_tournament_participation_current_scope_v1.sql',import.meta.url),'utf8').replaceAll('\r','');
  const source210=readFileSync(new URL('../../supabase/migrations/20270128000210_main_event_shared_create_config_v1.sql',import.meta.url),'utf8').replaceAll('\r','');
  const source220=readFileSync(new URL('../../supabase/migrations/20270128000220_tournament_tv_pool_shared_projection_v1.sql',import.meta.url),'utf8').replaceAll('\r','');
  assert.equal(createHash('sha256').update(source210).digest('hex'),'253002707e87fb7cc310c49dcd63343d5808f65f7769d50de40d0b3a1d5058ae','canonical210 source drift');
  assert.equal(createHash('sha256').update(source220).digest('hex'),'4a2052deddd7d4460895afd76861ef139b4f09c7661e5db4cd4faa384c812f1d','canonical220 source drift');
  const eventStart=source210.indexOf('ALTER TABLE public.tournament_events ADD COLUMN guarantee_amount numeric;'),eventEnd=source210.indexOf('\nDO $patch$',eventStart);
  assert(eventStart>=0&&eventEnd>eventStart,'canonical210 read metadata/guards boundary');
  const eventReadMetadata=source210.slice(eventStart,eventEnd).trim();
  assert(eventReadMetadata.includes('CREATE TRIGGER main_event_guarantee_frozen210')&&eventReadMetadata.includes('CREATE TRIGGER main_event_registration_parent210'),'canonical210 integrity guards missing');
  const summaries=[...source31.matchAll(/CREATE OR REPLACE FUNCTION public\.get_tournament_participation_counts_v1\([\s\S]*?AS \$\$([\s\S]*?)\$\$;/g)];
  const pools=[...source220.matchAll(/CREATE FUNCTION floor_private\.tournament_tv_pool_v1\([\s\S]*?AS \$\$([\s\S]*?)\$\$;/g)];
  assert.equal(summaries.length,1);assert.equal(pools.length,1);
  const summary=summaries[0][0],pool=pools[0][0];
  assert.equal(createHash('md5').update(summaries[0][1]).digest('hex'),'2075e3e28f93fdb7c4396d38264aecc4','original31 summary body drift');
  assert.equal(summary.split('AS $$')[0].replace(/\s+/g,' ').trim(),"CREATE OR REPLACE FUNCTION public.get_tournament_participation_counts_v1(p_tournament_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''",'summary metadata drift');
  assert.equal(pool.split('AS $$')[0].replace(/\s+/g,' ').trim(),"CREATE FUNCTION floor_private.tournament_tv_pool_v1(p_tournament_id uuid) RETURNS numeric LANGUAGE sql STABLE SET search_path=''",'pool metadata drift');
  // Reproduce only canonical220's exact summary addition. Do not replay its
  // unrelated token-display patch or the older31 private participation reader.
  const anchor=" RETURN jsonb_build_object('tournament_id',p_tournament_id,'counts',counts,";
  assert.equal(summary.split(anchor).length,2,'canonical220 summary anchor drift');
  const finalSummary=summary.replace(anchor,()=>anchor+"\n   'prize_pool',floor_private.tournament_tv_pool_v1(p_tournament_id),");
  const finalBody=finalSummary.match(/AS \$\$([\s\S]*?)\$\$;/)[1];
  assert.equal(createHash('md5').update(finalBody).digest('hex'),'01a198c3c2b2bdf5795aca7d187458ae','canonical31+220 summary drift');
  const statements=["BEGIN;SET LOCAL lock_timeout='5s';SET LOCAL statement_timeout='30s';",
    `DO $$ BEGIN IF current_user<>'postgres' OR current_database()<>'postgres'
     OR current_setting('vinpoker.isolated_tv_reader',true) IS DISTINCT FROM 'current-summary31-220'
     OR NOT EXISTS(SELECT 1 FROM public.clubs WHERE id='a2000000-0000-4000-8000-000000000001' AND name='Cashier Edge TEST')
     OR to_regprocedure('public.get_tournament_participation_counts_v1(uuid)') IS NOT NULL
     OR to_regprocedure('floor_private.tournament_tv_pool_v1(uuid)') IS NOT NULL
     OR EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.tournament_events'::regclass AND attname='guarantee_amount' AND NOT attisdropped)
     OR to_regprocedure('private.guard_main_event_guarantee210()') IS NOT NULL
     OR to_regprocedure('private.lock_main_event_registration210()') IS NOT NULL
     OR EXISTS(SELECT 1 FROM pg_trigger WHERE tgname IN ('main_event_guarantee_frozen210','main_event_registration_parent210'))
     OR EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.tournament_events'::regclass AND conname='tournament_events_guarantee_amount_v1_check')
     OR (SELECT md5(replace(prosrc,chr(13),'')) FROM pg_proc WHERE oid='floor_private.tournament_participation_v1(uuid)'::regprocedure) IS DISTINCT FROM 'b9624adaa8d7bb35713917486c40fe67'
     THEN RAISE EXCEPTION 'isolated_tv_summary_dependency_collision_or_drift';END IF;
     IF to_regprocedure('public.is_club_dealer_control(uuid,uuid)') IS NULL
       OR to_regprocedure('public.is_club_floor(uuid,uuid)') IS NULL
       OR to_regprocedure('public.is_club_tracker(uuid,uuid)') IS NULL
       OR to_regprocedure('public.is_club_cashier(uuid,uuid)') IS NULL
       OR to_regclass('public.multi_day_qualification_rules_v1') IS NULL
       OR (SELECT count(*) FROM pg_attribute WHERE attrelid=to_regclass('public.multi_day_payout_finalizations_v1') AND NOT attisdropped
        AND ((attname IN ('club_id','event_id','final_tournament_id') AND atttypid='uuid'::regtype)
          OR (attname IN ('direct_pool_vnd','recorded_overlay_vnd') AND atttypid='bigint'::regtype)))<>5
     THEN RAISE EXCEPTION 'isolated_tv_summary_read_dependency_missing';END IF;
    END $$;`,
    eventReadMetadata,
    pool,'ALTER FUNCTION floor_private.tournament_tv_pool_v1(uuid) OWNER TO postgres;',
    'REVOKE ALL ON FUNCTION floor_private.tournament_tv_pool_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;',
    finalSummary,'ALTER FUNCTION public.get_tournament_participation_counts_v1(uuid) OWNER TO postgres;',
    'REVOKE ALL ON FUNCTION public.get_tournament_participation_counts_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;',
    'GRANT EXECUTE ON FUNCTION public.get_tournament_participation_counts_v1(uuid) TO authenticated;',
    `DO $$ BEGIN IF (SELECT md5(replace(prosrc,chr(13),'')) FROM pg_proc WHERE oid='public.get_tournament_participation_counts_v1(uuid)'::regprocedure)<>'01a198c3c2b2bdf5795aca7d187458ae'
      OR has_function_privilege('anon','public.get_tournament_participation_counts_v1(uuid)','EXECUTE')
      OR has_function_privilege('service_role','public.get_tournament_participation_counts_v1(uuid)','EXECUTE')
      OR NOT has_function_privilege('authenticated','public.get_tournament_participation_counts_v1(uuid)','EXECUTE')
      OR NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.tournament_events'::regclass AND attname='guarantee_amount' AND atttypid='numeric'::regtype AND NOT attnotnull AND NOT attisdropped)
      OR (SELECT count(*) FROM pg_trigger WHERE tgname IN ('main_event_guarantee_frozen210','main_event_registration_parent210') AND NOT tgisinternal)<>2
      OR has_function_privilege('authenticated','private.guard_main_event_guarantee210()','EXECUTE')
      OR has_function_privilege('authenticated','private.lock_main_event_registration210()','EXECUTE')
     THEN RAISE EXCEPTION 'isolated_tv_summary_contract_drift';END IF;END $$;`,'COMMIT;'];
  writeFileSync(output,statements.join('\n')+'\n',{mode:0o600});
  console.log('EXACT_TV_READERS31_210_220_PREPARED');
  process.exit(0);
}
if (restoreFloorV6) {
  const source=readFileSync(new URL('../../supabase/migrations/20270128000031_tournament_participation_current_scope_v1.sql',import.meta.url),'utf8').replaceAll('\r\n','\n');
  const matches=[...source.matchAll(/CREATE OR REPLACE FUNCTION public\.get_tournament_participation_v1\([\s\S]*?AS \$\$([\s\S]*?)\$\$;/g)];
  assert.equal(matches.length,1,'unique original31 protected participation reader');
  assert.equal(createHash('md5').update(matches[0][1]).digest('hex'),'9b90170ca89209f493578df5796ad4ea','original31 reader body drift');
  assert.equal(matches[0][0].split('AS $$')[0].replace(/\s+/g,' ').trim(),"CREATE OR REPLACE FUNCTION public.get_tournament_participation_v1(p_tournament_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''",'original31 reader metadata drift');
  const statements=["BEGIN;SET LOCAL lock_timeout='5s';SET LOCAL statement_timeout='30s';",
    `DO $$ BEGIN IF current_user<>'postgres' OR current_database()<>'postgres'
     OR NOT EXISTS(SELECT 1 FROM public.clubs WHERE id='a2000000-0000-4000-8000-000000000001' AND name='Cashier Edge TEST')
     OR to_regprocedure('public.get_tournament_participation_v1(uuid)') IS NOT NULL
     OR md5(replace(pg_get_functiondef('floor_private.tournament_participation_v1(uuid)'::regprocedure),chr(13),''))<>'3ec6dd6e4db2e8f75602d2c62a925910'
     THEN RAISE EXCEPTION 'isolated_floor_v6_dependency_collision_or_drift';END IF;END $$;`,
    matches[0][0],
    'ALTER FUNCTION public.get_tournament_participation_v1(uuid) OWNER TO postgres;',
    'REVOKE ALL ON FUNCTION public.get_tournament_participation_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;',
    'GRANT EXECUTE ON FUNCTION public.get_tournament_participation_v1(uuid) TO authenticated;',
    'COMMIT;'];
  writeFileSync(output,statements.join('\n')+'\n',{mode:0o600});
  console.log('EXACT_FLOOR_V6_PROTECTED_READER_PREPARED');
  process.exit(0);
}
const sources = [
  readFileSync(new URL('../../supabase/pending-migrations/20260924165219_centerpoint_tournament_ops_release_v1.sql', import.meta.url), 'utf8'),
  readFileSync(new URL('../../supabase/pending-migrations/20260924065041_tv_layout_editor_v1.sql', import.meta.url), 'utf8'),
].map(text => text.replaceAll('\r\n', '\n'));
const contracts = [
  ['tournament_ops_release_allowed_v1', '0160d75ddd9d249efeea34d803a49517', 'uuid', 'service_role', 'p_club_id uuid', 'boolean', 'sql'],
  ['assert_tournament_ops_release_v1', 'd7c06019f0d68d56025f9879d1a43c73', 'uuid', 'service_role', 'p_club_id uuid', 'void', 'plpgsql'],
  ['tv_branding_storage_insert_allowed_v1', 'f35405660d81a073a754deb1fb2e837d', 'text,text', 'authenticated', 'p_bucket_id text, p_name text', 'boolean', 'sql'],
];
const statements = ['CREATE SCHEMA IF NOT EXISTS centerpoint_private;', 'REVOKE ALL ON SCHEMA centerpoint_private FROM PUBLIC, anon, authenticated;', 'GRANT USAGE ON SCHEMA centerpoint_private TO service_role, authenticated;', 'SET check_function_bodies = false;'];
for (const [name, hash, args, role, parameters, returns, language] of contracts) {
  const matches = sources.flatMap(source => [...source.matchAll(new RegExp(`CREATE OR REPLACE FUNCTION centerpoint_private\\.${name}\\([\\s\\S]*?AS \\$\\$([\\s\\S]*?)\\$\\$;`, 'g'))]);
  assert.equal(matches.length, 1, `exact source definition required: ${name}`);
  assert.equal(createHash('md5').update(matches[0][1]).digest('hex'), hash, `reviewed live body mismatch: ${name}`);
  const header = matches[0][0].split('AS $$')[0].replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').trim();
  assert.equal(header, `CREATE OR REPLACE FUNCTION centerpoint_private.${name}(${parameters}) RETURNS ${returns} LANGUAGE ${language} STABLE SECURITY DEFINER SET search_path = ''`, `reviewed signature/security metadata mismatch: ${name}`);
  statements.push(matches[0][0], `ALTER FUNCTION centerpoint_private.${name}(${args}) OWNER TO postgres;`, `REVOKE ALL ON FUNCTION centerpoint_private.${name}(${args}) FROM PUBLIC, anon, authenticated, service_role;`, `GRANT EXECUTE ON FUNCTION centerpoint_private.${name}(${args}) TO ${role};`);
}
// The captured public-only schema also omits the two private readers required
// by the existing public clock contract. Reconstruct their exact reviewed
// source bodies, without replaying seat-display triggers or writers.
const participationSource = readFileSync(new URL('../../supabase/migrations/20270128000031_tournament_participation_current_scope_v1.sql', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const displaySource = readFileSync(new URL('../../supabase/migrations/20270128000032_tournament_seat_display_preservation_v1.sql', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const participation = participationSource.match(/CREATE OR REPLACE FUNCTION floor_private\.tournament_participation_v1\(p_tournament_id uuid\)[\s\S]*?AS \$\$([\s\S]*?)\$\$;/);
const display = displaySource.match(/CREATE FUNCTION floor_private\.tournament_entry_display_v1\([\s\S]*?AS \$\$([\s\S]*?)\$\$;/);
assert.ok(participation && display, 'exact private clock dependency sources required');
const md5 = value => createHash('md5').update(value).digest('hex');
assert.equal(md5(participation[1]), '995b184cdb355082b73af4a75521c7ae');
assert.equal(md5(display[1]), '1fa4fcae06f56774b40913b83a6b239a');
for (const [definition, expectedHeader] of [
  [participation[0], "CREATE OR REPLACE FUNCTION floor_private.tournament_participation_v1(p_tournament_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''"],
  [display[0], "CREATE FUNCTION floor_private.tournament_entry_display_v1(p_entry_id uuid,p_player_id uuid,p_tournament_id uuid,p_entry_no integer) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''"],
]) {
  const header = definition.split('AS $$')[0].replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').trim();
  assert.equal(header, expectedHeader, 'exact clock dependency signature/security metadata');
}
const clockPatch = displaySource.slice(displaySource.indexOf("('floor_private.tournament_participation_v1(uuid)',"));
const replacements = [...clockPatch.slice(0, clockPatch.indexOf("('public.get_tracker_roster_snapshot_v1")).matchAll(/\$old\$([\s\S]*?)\$old\$,\s*\$new\$([\s\S]*?)\$new\$/g)];
assert.equal(replacements.length, 2, 'exact two display-reader replacements');
let clockBody = participation[1];
for (const [, before, after] of replacements) {
  assert.equal(clockBody.split(before).length, 2, 'unique clock dependency replacement');
  clockBody = clockBody.replace(before, after);
}
assert.equal(md5(clockBody), 'b9624adaa8d7bb35713917486c40fe67');
statements.push('CREATE SCHEMA IF NOT EXISTS floor_private;',
  "DO $$ BEGIN IF to_regprocedure('floor_private.tournament_participation_v1(uuid)') IS NOT NULL OR to_regprocedure('floor_private.tournament_entry_display_v1(uuid,uuid,uuid,integer)') IS NOT NULL THEN RAISE EXCEPTION 'isolated_clock_dependency_collision'; END IF; END $$;",
  display[0], participation[0].replace(participation[1], clockBody));
for (const signature of ['tournament_entry_display_v1(uuid,uuid,uuid,integer)', 'tournament_participation_v1(uuid)']) {
  statements.push(`ALTER FUNCTION floor_private.${signature} OWNER TO postgres;`, `REVOKE ALL ON FUNCTION floor_private.${signature} FROM PUBLIC, anon, authenticated, service_role;`);
}
statements.push('SET check_function_bodies = true;');
if (restoreClockPre32) {
  // The startup fixture restores only two private readers from31/32. Before
  // replaying complete32, reverse that exact fixture-only partial restoration.
  // No public writer/source rows, grants or original migration guard change.
  const rosterSource = readFileSync(new URL('../../supabase/migrations/20270128000030_tracker_roster_intent_fence_v1.sql', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const rosterDependencies = [];
  for (const [name, digest, signature, header] of [
    ['floor_private.tracker_roster_seat_token_v1', '67d7f5bb5ecc2272cd9d6e90d5fa0981', 'uuid,integer', "CREATE FUNCTION floor_private.tracker_roster_seat_token_v1(p_session uuid,p_seat integer) RETURNS text LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=''"],
    ['public.get_tracker_roster_snapshot_v1', 'de13e84ac47f4fb4638b40e0b21b3c37', 'uuid,uuid,uuid,bigint', "CREATE FUNCTION public.get_tracker_roster_snapshot_v1(p_tournament_id uuid,p_tournament_table_id uuid,p_table_session_id uuid,p_expected_epoch bigint) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''"],
  ]) {
    const matches = [...rosterSource.matchAll(new RegExp(`CREATE FUNCTION ${name.replace('.', '\\.')}\\([\\s\\S]*?AS \\$\\$([\\s\\S]*?)\\$\\$;`, 'g'))];
    assert.equal(matches.length, 1, 'unique original30 reader dependency');
    assert.equal(md5(matches[0][1]), digest, 'original30 reader dependency body drift');
    assert.equal(matches[0][0].split('AS $$')[0].replace(/\s+/g, ' ').trim(), header, 'original30 reader metadata drift');
    rosterDependencies.push(matches[0][0], `ALTER FUNCTION ${name}(${signature}) OWNER TO postgres;`,
      `REVOKE ALL ON FUNCTION ${name}(${signature}) FROM PUBLIC,anon,authenticated,service_role;`);
    if (name.startsWith('public.')) rosterDependencies.push(`GRANT EXECUTE ON FUNCTION ${name}(${signature}) TO authenticated;`);
  }
  const restore = ["BEGIN; SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='30s';",
    `DO $$ DECLARE e record;p pg_proc%ROWTYPE;BEGIN
      FOR e IN SELECT * FROM (VALUES
       ('floor_private.tournament_participation_v1(uuid)','b9624adaa8d7bb35713917486c40fe67'),
       ('floor_private.tournament_entry_display_v1(uuid,uuid,uuid,integer)','1fa4fcae06f56774b40913b83a6b239a')
      ) v(signature,digest) LOOP
       SELECT * INTO STRICT p FROM pg_proc WHERE oid=e.signature::regprocedure;
       IF md5(replace(p.prosrc,chr(13),''))<>e.digest OR p.proowner<>'postgres'::regrole
        OR NOT p.prosecdef OR p.provolatile<>'s' OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[]
        OR has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE')
        OR has_function_privilege('service_role',p.oid,'EXECUTE')
       THEN RAISE EXCEPTION 'isolated_partial_clock_restoration_drift: %',e.signature;END IF;
      END LOOP;
      IF to_regprocedure('floor_private.preserve_tournament_seat_display_v1()') IS NOT NULL
       OR EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.tournament_seats'::regclass AND tgname='trg_tournament_seat_display_preserve_v1')
      THEN RAISE EXCEPTION 'isolated_complete_display_migration_already_present';END IF;
      IF to_regprocedure('floor_private.tracker_roster_seat_token_v1(uuid,integer)') IS NOT NULL
       OR to_regprocedure('public.get_tracker_roster_snapshot_v1(uuid,uuid,uuid,bigint)') IS NOT NULL
      THEN RAISE EXCEPTION 'isolated_roster_reader_dependency_collision';END IF;
     END $$;`,
    participation[0],
    'DROP FUNCTION floor_private.tournament_entry_display_v1(uuid,uuid,uuid,integer) RESTRICT;',
    `DO $$ BEGIN IF md5(replace((SELECT prosrc FROM pg_proc WHERE oid='floor_private.tournament_participation_v1(uuid)'::regprocedure),chr(13),''))<>'995b184cdb355082b73af4a75521c7ae'
      THEN RAISE EXCEPTION 'isolated_pre32_participation_restore_failed';END IF;END $$;`,
    ...rosterDependencies,
    // Some local restore transports normalize the captured CRLF body. Original29
    // pins its raw definition; preserve or restore those exact bytes before replay.
    // Require both normalized semantic identity and the original raw digest.
    `DO $$ DECLARE p pg_proc%ROWTYPE;d text;restored text;BEGIN
      SELECT * INTO STRICT p FROM pg_proc WHERE oid='floor_private.floor_apply_tracker_moves_after_hand_v1()'::regprocedure;
      IF md5(replace(p.prosrc,chr(13),''))<>'8c1ebd7a420afbe687b7fc271147a1d7' OR p.proowner<>'postgres'::regrole
       OR NOT p.prosecdef OR p.provolatile<>'v' OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[]
       OR has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE')
       OR has_function_privilege('service_role',p.oid,'EXECUTE')
      THEN RAISE EXCEPTION 'isolated_deferred_consumer_capture_drift';END IF;
      d:=pg_get_functiondef(p.oid);
      IF md5(d)='ed7983412e3eca2d7a0554441be78cb2' THEN
       -- Linux restores retain the capture's exact CRLF body already.
       restored:=d;
      ELSE
       IF md5(d)<>'f3752a7203b642ae2a6108a586c12e77' OR md5(p.prosrc)<>'8c1ebd7a420afbe687b7fc271147a1d7'
       THEN RAISE EXCEPTION 'isolated_deferred_consumer_unknown_encoding';END IF;
       restored:=replace(d,p.prosrc,replace(p.prosrc,chr(10),chr(13)||chr(10)));
      END IF;
      IF md5(restored)<>'ed7983412e3eca2d7a0554441be78cb2'
      THEN RAISE EXCEPTION 'isolated_deferred_consumer_original_bytes_mismatch';END IF;
      IF restored IS DISTINCT FROM d THEN EXECUTE restored;END IF;
      IF md5(pg_get_functiondef(p.oid))<>'ed7983412e3eca2d7a0554441be78cb2'
       OR (SELECT proacl FROM pg_proc WHERE oid=p.oid) IS DISTINCT FROM p.proacl
      THEN RAISE EXCEPTION 'isolated_deferred_consumer_restoration_failed';END IF;
     END $$;`,
    'COMMIT;'];
  writeFileSync(output, restore.join('\n') + '\n', { mode: 0o600 });
  console.log('EXACT_PARTIAL_CLOCK_FIXTURE_REVERSAL_PREPARED');
} else {
writeFileSync(output, statements.join('\n') + '\n', { mode: 0o600 });
console.log('EXACT_CASHIER_PRIVATE_RUNTIME_DEPENDENCIES_PREPARED');
}
