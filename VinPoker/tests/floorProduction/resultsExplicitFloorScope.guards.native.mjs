import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const output=process.env.VINPOKER_RESULTS_FLOOR_GUARD_REPORT;
assert.ok(output,'Explicit owned-local report required');
const candidate=readFileSync(new URL('../../supabase/pending-migrations/20261210205643_results_explicit_floor_scope_v1.sql',import.meta.url),'utf8');
const hold=readFileSync(new URL('../../supabase/maintenance/results_explicit_floor_scope_hold_v1.sql',import.meta.url),'utf8');
const patch=candidate.match(/DO \$patch\$[\s\S]*?END \$patch\$;/)[0];
const reverse=hold.match(/DO \$hold\$[\s\S]*?END \$hold\$;/)[0];
const env={...process.env,PGHOST:'127.0.0.1',PGPORT:'5659',PGUSER:'postgres',PGDATABASE:'postgres',PGCONNECT_TIMEOUT:'3'};
for(const k of ['PGHOSTADDR','PGPASSWORD','PGSERVICE','PGSERVICEFILE','PGOPTIONS','DATABASE_URL','SUPABASE_DB_URL'])delete env[k];
const run=input=>spawnSync('D:/tools/PostgreSQL-17.11/bin/psql.exe',['-w','-X','-qAt','-v','ON_ERROR_STOP=1'],{env,input,encoding:'utf8',windowsHide:true,timeout:30000});
const sql=input=>{const r=run(input);assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
assert.equal(sql("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-native-full-journey-c0c27d1e-20261211');
assert.equal(sql('SHOW data_directory'),'/tmp/vinpoker-full-journey-c0c27d1e-20261211/data');
assert.equal(sql("SELECT to_regclass('ops_load_fixture_v1.schema_fence') IS NULL"),'t');
const fingerprint=()=>sql("SELECT md5(jsonb_agg(to_jsonb(p)ORDER BY p.oid)::text)FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname<>'information_schema'");
const facts=()=>sql("SELECT md5(jsonb_build_array((SELECT jsonb_agg(to_jsonb(t)ORDER BY t.id)FROM public.tournament_entries t),(SELECT jsonb_agg(to_jsonb(t)ORDER BY t.id)FROM public.cashier_buyin_movements t),(SELECT jsonb_agg(to_jsonb(t)ORDER BY t.actor_id,t.request_id)FROM floor_private.tournament_results_receipts424 t),(SELECT jsonb_agg(to_jsonb(t)ORDER BY t.tournament_id,t.source_hash)FROM floor_private.tournament_ranking_reviews296 t),(SELECT jsonb_agg(to_jsonb(t)ORDER BY t.id)FROM public.tournament_prize_payments t),(SELECT jsonb_agg(to_jsonb(t)ORDER BY t.id)FROM public.tournament_close_report t))::text)");
const before=fingerprint(),beforeFacts=facts(),results=[];
for(const [name,change]of[
 ['legacy-owner',"ALTER FUNCTION public.finalize_tournament_results(uuid) OWNER TO service_role;"],
 ['legacy-direct-grant',"GRANT EXECUTE ON FUNCTION public.finalize_tournament_results(uuid) TO authenticated;"],
 ['legacy-algorithm-config',"ALTER FUNCTION public.finalize_tournament_results(uuid) SET search_path TO public,extensions;"],
 ['endpoint-owner',"ALTER FUNCTION public.finalize_tournament_results_v1(jsonb) OWNER TO service_role;"],
 ['endpoint-auth-revoked',"REVOKE EXECUTE ON FUNCTION public.finalize_tournament_results_v1(jsonb) FROM authenticated;"],
 ['endpoint-config',"ALTER FUNCTION public.finalize_tournament_results_v1(jsonb) SET lock_timeout TO '1s';"],
 ['floor-predicate-owner',"ALTER FUNCTION public.is_club_floor(uuid,uuid) OWNER TO service_role;"],
 ['unexpected-server-caller',"CREATE FUNCTION floor_private.results_floor_unexpected_caller(p_tour uuid)RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$BEGIN RETURN public.finalize_tournament_results(p_tour);END$$;"],
 // Candidate has created the helper when its ACL postcheck fails. Rollback must remove it and restore the old endpoint.
 ['helper-default-acl-atomicity',"ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA floor_private GRANT EXECUTE ON FUNCTIONS TO supabase_admin;"],
]){
 const r=run('BEGIN;'+reverse+'\n'+change+'\n'+patch+'\nROLLBACK;');
 assert.notEqual(r.status,0,name);assert.match(r.stderr,/explicit_floor_results_(?:dependency|acl|caller|helper)_/);
 assert.equal(fingerprint(),before,name+' catalog not restored');assert.equal(facts(),beforeFacts);
 results.push({name,rejected:true,catalogRestored:true,businessFactsUnchanged:true});
}
let r=run(candidate);assert.notEqual(r.status,0);assert.match(r.stderr,/explicit_floor_results_dependency_drift/);
assert.equal(fingerprint(),before);results.push({name:'duplicate-install',rejected:true,catalogRestored:true});
for(const [name,change]of[
 ['hold-helper-client-grant',"GRANT EXECUTE ON FUNCTION floor_private.finalize_tournament_results_floor_v1(uuid) TO anon;"],
 ['hold-endpoint-owner',"ALTER FUNCTION public.finalize_tournament_results_v1(jsonb) OWNER TO service_role;"],
 ['hold-endpoint-grant-option',"GRANT EXECUTE ON FUNCTION public.finalize_tournament_results_v1(jsonb) TO authenticated WITH GRANT OPTION;"],
]){
 r=run('BEGIN;'+change+'\n'+reverse+'\nROLLBACK;');assert.notEqual(r.status,0,name);assert.match(r.stderr,/explicit_floor_results_hold_(?:acl_)?drift/);
 assert.equal(fingerprint(),before);assert.equal(facts(),beforeFacts);results.push({name,rejected:true,catalogRestored:true,businessFactsUnchanged:true});
}
r=run("BEGIN;ALTER FUNCTION public.finalize_tournament_results(uuid) SET search_path TO public,extensions;SELECT floor_private.finalize_tournament_results_floor_v1('a3000000-0000-4000-8000-000000000001');ROLLBACK;");
assert.notEqual(r.status,0);assert.match(r.stderr,/floor_results_algorithm_drift/);assert.equal(fingerprint(),before);assert.equal(facts(),beforeFacts);
results.push({name:'runtime-algorithm-drift',rejected:true,catalogRestored:true,businessFactsUnchanged:true});
sql('BEGIN;'+reverse+'\n'+patch+'\nROLLBACK;');assert.equal(fingerprint(),before);assert.equal(facts(),beforeFacts);
results.push({name:'hold-and-reapply-rollback',catalogRestored:true,businessFactsUnchanged:true});
sql('BEGIN;'+reverse.replace(/\r?\n/g,'\r\n')+'\n'+patch.replace(/\r?\n/g,'\r\n')+'\nROLLBACK;');assert.equal(fingerprint(),before);assert.equal(facts(),beforeFacts);
results.push({name:'crlf-hold-and-reapply-rollback',catalogRestored:true,businessFactsUnchanged:true});
writeFileSync(output,JSON.stringify({kind:'EXPLICIT_FLOOR_RESULTS_NATIVE_GUARD_AND_HOLD_PASS',results,fingerprintBefore:before,fingerprintAfter:fingerprint(),businessBefore:beforeFacts,businessAfter:facts(),qualification:false,productionChanged:false},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({output,cases:results.length,allPassed:true}));
