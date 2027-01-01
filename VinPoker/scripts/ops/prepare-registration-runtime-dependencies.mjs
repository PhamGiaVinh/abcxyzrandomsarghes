import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {isAbsolute,basename,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const manifest=JSON.parse(readFileSync(new URL('./registration-runtime-sources.json',import.meta.url),'utf8'));
const digest=text=>createHash('sha256').update(text).digest('hex');
export function buildRegistrationRuntimeSql(readSource=url=>readFileSync(url,'utf8')) {
 assert.equal(manifest.kind,'isolated-current-ci-registration-original33');
 assert.equal(manifest.sources.length,33);
 assert.equal(manifest.corrections.length,2);
 const modePath='supabase/migrations/20270128000013_floor_mode_request_safe_boundary_v1.sql';
 const mode=readSource(new URL('../../'+modePath,import.meta.url)).replaceAll('\r','');
 assert.equal(digest(mode),manifest.modeSourceSha256Lf,'mode source drift');
 const start=mode.indexOf('CREATE TABLE floor_private.table_mode_requests_v1 ('),end=mode.indexOf('CREATE FUNCTION floor_private.resolve_table_mode_request_v1(');
 assert(start>=0&&end>start);const ddl=mode.slice(start,end).trim();assert.equal(digest(ddl),manifest.modeDdlSha256,'mode DDL source drift');
 const parts=[`BEGIN;
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='30s';
DO $context$ BEGIN
 IF current_user<>'postgres' OR current_database()<>'postgres'
 OR current_setting('vinpoker.isolated_current_registration',true)IS DISTINCT FROM'd23-original33'
 OR EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM public.clubs)
 OR to_regclass('floor_private.table_mode_requests_v1')IS NOT NULL
 OR to_regprocedure('public.cashier_route_app_registration_v2(uuid,uuid,boolean)')IS NOT NULL
 THEN RAISE EXCEPTION 'isolated_current_registration_context_required';END IF;
END $context$;`,ddl];
 for(const item of [...manifest.sources,...manifest.corrections]){
  assert.match(item.path,/^supabase\/(?:pending-migrations|migrations)\/\d{14}_[a-z0-9_]+\.sql$/);
  const source=readSource(new URL('../../'+item.path,import.meta.url)).replaceAll('\r','');
  assert.equal(digest(source),item.sha256Lf,'registration source drift: '+item.path);
  const begins=(source.match(/^BEGIN;$/gm)||[]).length,commits=(source.match(/^COMMIT;\s*$/gm)||[]).length;
  assert.equal(begins,commits);assert(begins<=1);
  parts.push('-- BEGIN '+(manifest.corrections.includes(item)?'CORRECTION ':'ORIGINAL ')+basename(item.path),source.replace(/^BEGIN;\n/m,'').replace(/^COMMIT;\s*$/m,''));
 }
 const ci=readSource(new URL('./cashier-tour-real-e2e.sh',import.meta.url)).replaceAll('\r','');
 const marker="<<'PAID_SEATING_PREFLIGHT'\n",begin=ci.indexOf(marker)+marker.length,finish=ci.indexOf('\nPAID_SEATING_PREFLIGHT',begin);
 assert(begin>=marker.length&&finish>begin);const preflight=ci.slice(begin,finish);
 assert.equal(digest(preflight),manifest.paidPreflightSha256,'paid CI preflight source drift');
 parts.push(preflight,`DO $contracts$ BEGIN
 IF has_function_privilege('anon','public.cashier_route_app_registration_v2(uuid,uuid,boolean)','EXECUTE')
 OR has_function_privilege('authenticated','public.cashier_route_app_registration_v2(uuid,uuid,boolean)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.cashier_route_app_registration_v2(uuid,uuid,boolean)','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.cashier_create_buyin_intent_v2(uuid,uuid)','EXECUTE')
 OR has_function_privilege('anon','public.cashier_route_verified_intent_bank_v2(uuid,boolean)','EXECUTE')
 OR has_function_privilege('authenticated','public.cashier_route_verified_intent_bank_v2(uuid,boolean)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.cashier_route_verified_intent_bank_v2(uuid,boolean)','EXECUTE')
 OR EXISTS(SELECT 1 FROM private.v04_settings_v1 WHERE enabled)
 OR EXISTS(SELECT 1 FROM private.registration_notice_settings_v1 WHERE enabled)
 THEN RAISE EXCEPTION 'isolated_current_registration_contract_failed';END IF;
END $contracts$;`,'COMMIT;');
 return parts.join('\n')+'\n';
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const output=process.argv[2];assert.equal(process.argv.length,3);
 assert(output&&isAbsolute(output)&&basename(output)==='registration-runtime-dependencies.sql','exact absolute disposable output required');
 writeFileSync(output,buildRegistrationRuntimeSql(),{flag:'wx',mode:0o600});
 console.log('ISOLATED_CURRENT_REGISTRATION_ORIGINAL33_PREPARED');
}
