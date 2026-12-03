import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {lstatSync, readFileSync, realpathSync} from 'node:fs';
import {resolve} from 'node:path';
import {canonicalSqlText, resolveWithinRoot, scanMigrationSource} from './ops-1359-release-gate.mjs';
import {backendObjectScope, backendSnapshotSql} from './all-fixes-backend-object-contract.mjs';

// Preparation only. This module has no credentials, network client or apply path.
export const payrollManifestSha256='4a4825c3e16b783472a74fd823210841b70c66dc8604bc78ce8ce62c14fab90b';
const manifestPath='scripts/ops/payroll-e05-release-manifest.json';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
function readBoundFile(root,file){
  const full=resolveWithinRoot(root,file);
  assert.ok(lstatSync(full).isFile(),'Package path must be a regular file');
  assert.equal(realpathSync(full),resolve(realpathSync(root),file),'Package symlink escaped source root');
  return readFileSync(full);
}
export function preparePayrollRelease(root){
  const bytes=canonicalSqlText(readBoundFile(root,manifestPath));
  assert.equal(digest(bytes),payrollManifestSha256,'Reviewed release manifest differs');
  const manifest=JSON.parse(bytes);
  assert.equal(manifest.projectRef,'orlesggcjamwuknxwcpk');
  assert.equal(manifest.applyEnabled,false);
  assert.equal(manifest.productionApproved,false);
  assert.equal(manifest.migrations.length,12);
  const migrations=manifest.migrations.map((item,index)=>{
    assert.equal(item.version,index===11?'20270128000416':String(20270128000356n+BigInt(index)));
    assert.equal(item.order,index+1);
    assert.equal(item.path,`supabase/migrations/${item.version}_${item.name}.sql`);
    const sql=canonicalSqlText(readBoundFile(root,item.path));
    const reviewed=canonicalSqlText(readBoundFile(root,item.reviewedPendingPath));
    assert.equal(digest(sql),item.sha256,`Active SQL differs: ${item.version}`);
    assert.equal(digest(reviewed),item.reviewedPendingSha256,`Reviewed pending SQL differs: ${item.version}`);
    assert.equal(reviewed.replace(/\n+$/, '\n'),sql,'Forward SQL differs beyond final LF normalization');
    scanMigrationSource(sql);
    return {...item,sql};
  });
  return {...manifest,manifestSha256:payrollManifestSha256,migrations};
}
export function payrollPreflightSql(prepared){
  assert.equal(prepared.manifestSha256,payrollManifestSha256);
  const sql=prepared.migrations.map(x=>x.sql).join('\n');
  const scope=backendObjectScope(sql);
  // The final staff guard lists unqualified identities inside a JSON literal.
  for(const match of sql.matchAll(/"identity":"([a-z_][a-z_0-9.]*)\(/gi))
    scope.functionNames.push(match[1].includes('.')?match[1]:'public.'+match[1]);
  for(const match of sql.matchAll(/\b(?:FROM|JOIN|UPDATE|INTO|ON)\s+((?:public|floor_private|storage)\.[a-z_][a-z_0-9]*)/gi))
    scope.tableNames.push(match[1].toLowerCase());
  scope.functionNames=[...new Set(scope.functionNames)].sort();
  scope.tableNames=[...new Set(scope.tableNames)].sort();
  const literals=values=>values.map(x=>"'"+x.replaceAll("'","''")+"'").join(',')||'NULL';
  const tables=literals(scope.tableNames),functions=literals(scope.functionNames);
  const versions=literals(prepared.migrations.flatMap(x=>[x.version,x.reviewedPendingVersion]));
  const names=literals(prepared.migrations.map(x=>x.name));
  const base=backendSnapshotSql(scope).trim().replace(/;$/,'');
  return `BEGIN READ ONLY;
SET LOCAL statement_timeout='15s';
WITH core AS (${base}), candidate_ledger AS (
 SELECT version,name,encode(extensions.digest(convert_to(replace(array_to_string(statements,E'\n'),chr(13),''),'UTF8'),'sha256'),'hex') AS normalized_sql_sha256
 FROM supabase_migrations.schema_migrations WHERE version IN (${versions}) OR name IN (${names})
), all_table_policies AS (
 SELECT n.nspname||'.'||c.relname AS relation,p.polname AS name,p.polpermissive AS permissive,p.polcmd::text AS command,
 ARRAY(SELECT CASE WHEN r=0 THEN 'PUBLIC' ELSE pg_get_userbyid(r) END FROM unnest(p.polroles) r ORDER BY 1) AS roles,
 pg_get_expr(p.polqual,p.polrelid) AS using_expression,pg_get_expr(p.polwithcheck,p.polrelid) AS check_expression
 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname||'.'||c.relname IN (${tables})
), raw_function_fingerprints AS (
 SELECT n.nspname||'.'||p.proname AS name,pg_get_function_identity_arguments(p.oid) AS args,
 md5(p.prosrc) AS raw_body_md5,md5(pg_get_functiondef(p.oid)) AS raw_definition_md5,
 p.proacl::text AS raw_acl,
 ARRAY(SELECT row(pg_get_userbyid(x.grantor),CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.grantee) END,x.privilege_type,x.is_grantable)::text
 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x ORDER BY 1) AS expanded_acl,
 md5(replace(p.prosrc,chr(13),'')) AS lf_body_md5,md5(replace(pg_get_functiondef(p.oid),chr(13),'')) AS lf_definition_md5
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname||'.'||p.proname IN (${functions}) AND p.prokind IN ('f','p')
), column_acl AS (
 SELECT n.nspname||'.'||c.relname AS relation,a.attname AS name,a.attacl::text AS raw_acl,
 ARRAY(SELECT row(pg_get_userbyid(x.grantor),CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.grantee) END,x.privilege_type,x.is_grantable)::text
 FROM aclexplode(a.attacl) x ORDER BY 1) AS expanded_acl
 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE a.attnum>0 AND NOT a.attisdropped AND n.nspname||'.'||c.relname IN (${tables})
), table_acl AS (
 SELECT n.nspname||'.'||c.relname AS relation,c.relacl::text AS raw_acl,
 ARRAY(SELECT row(pg_get_userbyid(x.grantor),CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.grantee) END,x.privilege_type,x.is_grantable)::text
 FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) x ORDER BY 1) AS expanded_acl
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname||'.'||c.relname IN (${tables})
), all_scoped_constraints AS (
 SELECT n.nspname||'.'||c.relname AS relation,x.conname AS name,x.contype::text AS type,x.convalidated AS validated,
 x.condeferrable AS deferrable,x.condeferred AS deferred,pg_get_constraintdef(x.oid,true) AS definition
 FROM pg_constraint x JOIN pg_class c ON c.oid=x.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname||'.'||c.relname IN (${tables})
), all_scoped_triggers AS (
 SELECT n.nspname||'.'||c.relname AS relation,t.tgname AS name,t.tgenabled::text AS enabled,t.tgisinternal AS internal,
 pg_get_triggerdef(t.oid,true) AS definition
 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname||'.'||c.relname IN (${tables})
), all_scoped_indexes AS (
 SELECT n.nspname||'.'||c.relname AS relation,ic.relname AS name,i.indisvalid AS valid,i.indisready AS ready,i.indislive AS live,
 pg_get_indexdef(i.indexrelid) AS definition
 FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_class ic ON ic.oid=i.indexrelid
 WHERE n.nspname||'.'||c.relname IN (${tables})
) SELECT (core.contract::jsonb||jsonb_build_object(
 'project_ref','orlesggcjamwuknxwcpk','manifest_sha256','${payrollManifestSha256}',
 'candidate_ledger',coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY version) FROM candidate_ledger x),'[]'::jsonb),
 'candidate_ledger_empty',NOT EXISTS(SELECT 1 FROM candidate_ledger),
 'all_table_policies',coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY relation,name) FROM all_table_policies x),'[]'::jsonb),
 'column_acl',coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY relation,name) FROM column_acl x),'[]'::jsonb),
 'table_acl',coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY relation) FROM table_acl x),'[]'::jsonb),
 'all_scoped_constraints',coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY relation,name) FROM all_scoped_constraints x),'[]'::jsonb),
 'all_scoped_triggers',coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY relation,name) FROM all_scoped_triggers x),'[]'::jsonb),
 'all_scoped_indexes',coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY relation,name) FROM all_scoped_indexes x),'[]'::jsonb),
 'raw_function_fingerprints',coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY name,args) FROM raw_function_fingerprints x),'[]'::jsonb)
))::text AS contract FROM core;
ROLLBACK;
`;
}
