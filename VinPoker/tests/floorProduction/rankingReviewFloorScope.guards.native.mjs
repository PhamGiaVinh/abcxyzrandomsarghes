import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const output=process.env.VINPOKER_RANKING_FLOOR_GUARD_REPORT;
assert.ok(output,'Explicit owned-local report required');
const candidate=readFileSync(new URL('../../supabase/pending-migrations/20261210181248_ranking_review_floor_scope_v1.sql',import.meta.url),'utf8');
const hold=readFileSync(new URL('../../supabase/maintenance/ranking_review_floor_scope_hold_v1.sql',import.meta.url),'utf8');
const patch=candidate.match(/DO \$patch\$[\s\S]*?END \$patch\$;/)[0];
const reverse=hold.match(/DO \$hold\$[\s\S]*?END \$hold\$;/)[0];
const env={...process.env,PGHOST:'127.0.0.1',PGPORT:'5659',PGUSER:'postgres',PGDATABASE:'postgres',PGCONNECT_TIMEOUT:'3'};
for(const k of ['PGHOSTADDR','PGPASSWORD','PGSERVICE','PGSERVICEFILE','PGOPTIONS','DATABASE_URL','SUPABASE_DB_URL'])delete env[k];
const run=input=>spawnSync('D:/tools/PostgreSQL-17.11/bin/psql.exe',['-w','-X','-qAt','-v','ON_ERROR_STOP=1'],{env,input,encoding:'utf8',windowsHide:true,timeout:30000});
const sql=input=>{const r=run(input);assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
assert.equal(sql("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-native-current-auth-3d09-20261211');
assert.equal(sql('SHOW data_directory'),'/tmp/vinpoker-current-auth-3d09-20261211/data');
const fingerprint=()=>sql("SELECT md5((SELECT jsonb_agg(to_jsonb(p)ORDER BY p.oid)::text FROM pg_proc p WHERE p.oid IN('public.is_club_floor(uuid,uuid)'::regprocedure,'public.get_tournament_ranking_review_v1(uuid)'::regprocedure,'public.confirm_tournament_ranking_review_v1(uuid,text,uuid[],uuid,uuid)'::regprocedure,'public.finalize_tournament_results_v1(jsonb)'::regprocedure,'public.get_tournament_results_finalization_receipt_v1(jsonb)'::regprocedure)))");
const facts=()=>sql("SELECT jsonb_build_object('reviews',(SELECT count(*)FROM floor_private.tournament_ranking_reviews296),'results',(SELECT count(*)FROM floor_private.tournament_results_receipts424),'places',(SELECT count(*)FROM public.tournament_entries WHERE finished_place IS NOT NULL),'payments',(SELECT count(*)FROM public.tournament_prize_payments),'closed',(SELECT count(*)FROM public.tournament_close_report))::text");
const before=fingerprint(),beforeFacts=facts(),results=[];
for(const [name,change] of [
 ['parent-owner',"ALTER FUNCTION public.get_tournament_ranking_review_v1(uuid) OWNER TO service_role;"],
 ['parent-anon-grant',"GRANT EXECUTE ON FUNCTION public.get_tournament_ranking_review_v1(uuid) TO anon;"],
 ['parent-auth-revoked',"REVOKE EXECUTE ON FUNCTION public.get_tournament_ranking_review_v1(uuid) FROM authenticated;"],
 ['parent-search-path',"ALTER FUNCTION public.get_tournament_ranking_review_v1(uuid) SET search_path TO public;"],
 // First function is already patched inside this transaction when the second
 // guard rejects. Connection rollback must restore both original patched bodies.
 ['second-parent-drift',"ALTER FUNCTION public.confirm_tournament_ranking_review_v1(uuid,text,uuid[],uuid,uuid) SET lock_timeout TO '1s';"],
 ['floor-predicate-drift',"ALTER FUNCTION public.is_club_floor(uuid,uuid) SET search_path TO public,extensions;"],
 ['floor-predicate-owner',"ALTER FUNCTION public.is_club_floor(uuid,uuid) OWNER TO service_role;"],
]){
 const r=run('BEGIN;'+reverse+'\n'+change+'\n'+patch+'\nROLLBACK;');
 assert.notEqual(r.status,0,name);assert.match(r.stderr,/ranking_floor_scope_(?:parent|dependency)_drift/);
 assert.equal(fingerprint(),before,name+' catalog not restored');assert.equal(facts(),beforeFacts);
 results.push({name,rejected:true,catalogRestored:true});
}
const duplicate=run(candidate);assert.notEqual(duplicate.status,0);assert.match(duplicate.stderr,/ranking_floor_scope_parent_drift/);assert.equal(fingerprint(),before);results.push({name:'duplicate-install',rejected:true,catalogRestored:true});
sql('BEGIN;'+reverse+'\n'+patch+'\nROLLBACK;');assert.equal(fingerprint(),before);assert.equal(facts(),beforeFacts);results.push({name:'hold-and-reapply-rollback',catalogRestored:true,businessFactsUnchanged:true});
writeFileSync(output,JSON.stringify({kind:'RANKING_FLOOR_SCOPE_NATIVE_GUARD_AND_HOLD_PASS',results,fingerprintBefore:before,fingerprintAfter:fingerprint(),businessFactsBefore:JSON.parse(beforeFacts),businessFactsAfter:JSON.parse(facts()),qualification:false,productionChanged:false},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({output,cases:results.length,allPassed:true}));
