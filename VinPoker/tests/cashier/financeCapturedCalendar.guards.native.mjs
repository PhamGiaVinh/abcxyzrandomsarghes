import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const output=process.env.VINPOKER_CAPTURED_CALENDAR_GUARD_REPORT;
assert.ok(output,'Explicit local report required');
const candidate=readFileSync(new URL('../../supabase/pending-migrations/20261210173509_finance_captured_calendar_source_v1.sql',import.meta.url),'utf8');
const guard=candidate.match(/DO \$parent\$[\s\S]*?END \$parent\$;/)[0];
const hold=readFileSync(new URL('../../supabase/maintenance/finance_captured_calendar_api_hold_v1.sql',import.meta.url),'utf8');
const env={...process.env,PGHOST:'127.0.0.1',PGPORT:'5659',PGUSER:'postgres',PGDATABASE:'postgres',PGCONNECT_TIMEOUT:'3'};
for(const k of ['PGHOSTADDR','PGPASSWORD','PGSERVICE','PGSERVICEFILE','PGOPTIONS','DATABASE_URL','SUPABASE_DB_URL'])delete env[k];
const run=input=>spawnSync('D:/tools/PostgreSQL-17.11/bin/psql.exe',['-w','-X','-qAt','-v','ON_ERROR_STOP=1'],{env,input,encoding:'utf8',windowsHide:true,timeout:30000});
const sql=input=>{const r=run(input);assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
assert.equal(sql("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-native-current-auth-3d09-20261211');
assert.equal(sql('SHOW data_directory'),'/tmp/vinpoker-current-auth-3d09-20261211/data');
const fingerprint=()=>sql("SELECT md5((SELECT jsonb_agg(to_jsonb(p)ORDER BY p.oid)::text FROM pg_proc p WHERE p.oid IN('public.get_club_finance_summary(timestamptz,timestamptz,uuid)'::regprocedure,'public.get_club_finance_summary_v2(date,date,uuid)'::regprocedure)))");
const before=fingerprint(),results=[];
for(const [name,change] of [
 ['parent-owner',"ALTER FUNCTION public.get_club_finance_summary(timestamptz,timestamptz,uuid) OWNER TO service_role;"],
 ['parent-anon-grant',"GRANT EXECUTE ON FUNCTION public.get_club_finance_summary(timestamptz,timestamptz,uuid) TO anon;"],
 ['parent-auth-revoked',"REVOKE EXECUTE ON FUNCTION public.get_club_finance_summary(timestamptz,timestamptz,uuid) FROM authenticated;"],
 ['parent-search-path',"ALTER FUNCTION public.get_club_finance_summary(timestamptz,timestamptz,uuid) SET search_path TO public,extensions;"],
]){
 const r=run('BEGIN;'+change+'\n'+guard+'\nROLLBACK;');
 assert.notEqual(r.status,0,name);assert.ok(r.stderr.includes('finance_captured_calendar_parent_drift'),r.stderr);assert.equal(fingerprint(),before,name+' did not roll back');results.push({name,rejected:true,catalogRestored:true});
}
const duplicate=run(candidate);assert.notEqual(duplicate.status,0);assert.ok(duplicate.stderr.includes('finance_captured_calendar_namespace_drift'));assert.equal(fingerprint(),before);results.push({name:'duplicate-api-collision',rejected:true,catalogRestored:true});
// Test the exact hold under an outer rollback, including all original checks.
assert.equal((hold.match(/^BEGIN;$/gm)||[]).length,1);assert.equal((hold.match(/^COMMIT;$/gm)||[]).length,1);
sql('BEGIN;'+hold.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,'')+"\nDO $$ BEGIN ASSERT NOT has_function_privilege('authenticated','public.get_club_finance_summary_v2(date,date,uuid)','EXECUTE');ASSERT md5(replace(pg_get_functiondef('public.get_club_finance_summary(timestamptz,timestamptz,uuid)'::regprocedure),chr(13),''))='a90e29499e6c36d8551a0df656358c79';END $$;ROLLBACK;");
assert.equal(fingerprint(),before);results.push({name:'api-hold-rollback',heldAuthenticated:true,parentPreserved:true,catalogRestored:true});
assert.equal(sql('SELECT count(*)FROM public.clubs'),'0');assert.equal(sql('SELECT count(*)FROM auth.users'),'0');
writeFileSync(output,JSON.stringify({kind:'CAPTURED_CALENDAR_NATIVE_GUARD_AND_HOLD_PASS',results,sourceFile:fileURLToPath(new URL('../../supabase/pending-migrations/20261210173509_finance_captured_calendar_source_v1.sql',import.meta.url)),fingerprintBefore:before,fingerprintAfter:fingerprint(),businessFixtureRows:0,qualification:false,productionChanged:false},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({output,cases:results.length,allPassed:true}));
