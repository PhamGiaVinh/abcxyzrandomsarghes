// Dedicated Floor dispatch; legacy finalizer and automatic callers remain unchanged.
// Two live PostgreSQL sessions on an explicitly owned disposable clone.
// Never create/reseed a database here; preserve a consumed clone for inspection.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {existsSync,writeFileSync} from 'node:fs';
import {isAbsolute} from 'node:path';
assert.equal(process.env.VINPOKER_RESULTS_FLOOR_NATIVE,'1');
assert.equal(process.env.PGHOST,'127.0.0.1');
const clone='vinpoker_results_floor_concurrency_20261211',source='postgres';
assert.equal(process.env.PGDATABASE,clone);
const executable=process.env.VINPOKER_RESULTS_FLOOR_PSQL,evidence=process.env.VINPOKER_RESULTS_FLOOR_EVIDENCE;
assert.ok(executable&&isAbsolute(executable)&&evidence&&isAbsolute(evidence)&&!existsSync(evidence));
const args=['-w','-X','-qAt','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'];
const raw=(db,input)=>spawnSync(executable,args,{env:{...process.env,PGDATABASE:db},input,encoding:'utf8',windowsHide:true,timeout:6000,maxBuffer:3e6});
const sql=(db,input)=>{const r=raw(db,input);assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
assert.equal(sql(clone,"SELECT shobj_description(oid,'pg_database') FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-results-floor-concurrency-20261211-source-c0c27d1e');
assert.equal(sql(source,"SELECT shobj_description(oid,'pg_database') FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-native-full-journey-c0c27d1e-20261211');
for(const db of [clone,source]){
 assert.equal(sql(db,'SHOW data_directory'),'/tmp/vinpoker-full-journey-c0c27d1e-20261211/data');
 assert.equal(sql(db,"SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='net'"),'0');
}
assert.equal(sql(clone,"SELECT md5(replace(pg_get_functiondef('public.finalize_tournament_results_v1(jsonb)'::regprocedure),chr(13),''))"),'4d4e3f1e8e9f2eeb62942c77fb592d14');
assert.equal(sql(clone,'SELECT count(*) FROM floor_private.tournament_results_receipts424'),'0','clone already consumed; inspect retained evidence instead of rerunning');
const protectedTables=['cashier_buyin_movements','tournament_prize_payments','tournament_close_report','tournament_seats','tournament_chip_counts','game_tables','table_sessions','tournament_tables','tournament_hands','hand_players','tournament_eliminations'];
const gameProof=db=>sql(db,`SELECT md5(jsonb_build_array(${protectedTables.map(t=>`(SELECT jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)::text) FROM public.${t} r)`).join(',')},(SELECT jsonb_agg(to_jsonb(r)-'finished_place'-'updated_at' ORDER BY id) FROM public.tournament_entries r))::text)`);
const catalogProof=db=>sql(db,"SELECT md5(jsonb_agg(to_jsonb(p) ORDER BY p.oid)::text) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname<>'information_schema'");
const before={sourceGame:gameProof(source),sourceCatalog:catalogProof(source),cloneGame:gameProof(clone),cloneCatalog:catalogProof(clone)};
const actor='fa857000-0000-4000-8000-000000000015',tour='fa857000-0000-4000-8000-000000000002';
const auth=`SET LOCAL request.jwt.claim.sub='${actor}';SET LOCAL request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';SET LOCAL ROLE authenticated;`;
const view=JSON.parse(sql(clone,`BEGIN;${auth}SELECT public.get_tournament_ranking_review_v1('${tour}');ROLLBACK;`));
assert.equal(view.source.hasOfficial,false);assert.equal(view.source.activeHand,false);assert.equal(view.source.requiresReview,true);assert.ok(view.review);
const intent={actor_id:actor,request_id:'ac884000-0000-4000-8000-000000000023',tournament_id:tour,expected_source_hash:view.source.sourceHash};
const competing={...intent,request_id:'ac884000-0000-4000-8000-000000000024'};
const literal=value=>"'"+JSON.stringify(value).replaceAll("'","''")+"'::jsonb";
const call=value=>`public.finalize_tournament_results_v1(${literal(value)})`;
const session=spawn(executable,args,{env:process.env,stdio:['pipe','pipe','pipe'],windowsHide:true,timeout:20000});
let output='',errors='',terminal=false,phase='writer-a',failure=null,result=null;
session.stdout.on('data',b=>output+=b);session.stderr.on('data',b=>errors+=b);
const done=new Promise((resolve,reject)=>{session.once('error',reject);session.once('close',code=>{terminal=true;resolve(code);});});
const until=async marker=>{const end=Date.now()+8000;while(!output.includes(marker)){assert.ok(!terminal,errors);assert.ok(Date.now()<end,'live PostgreSQL barrier not reached');await new Promise(r=>setTimeout(r,25));}};
const transcript=[];
try{
 session.stdin.write(`BEGIN;SET LOCAL statement_timeout='5s';SET LOCAL idle_in_transaction_session_timeout='10s';${auth}SELECT 'WRITER_A:'||${call(intent)}::text;SELECT 'WRITER_A_HELD';\n`);
 await until('WRITER_A_HELD');
 const first=JSON.parse(output.split(/\r?\n/).find(x=>x.startsWith('WRITER_A:')).slice('WRITER_A:'.length));assert.equal(first.status,'finalized');
 phase='same-key-overlap';
 const same=raw(clone,`BEGIN;${auth}SELECT ${call(intent)};COMMIT;`);
 assert.notEqual(same.status,0);assert.match(same.stderr,/55P03/);assert.match(same.stderr,/pg_advisory_xact_lock/);
 transcript.push({case:'same-key-overlap',sqlState:'55P03',lock:'request-advisory',committed:false});
 phase='different-key-overlap';
 const different=raw(clone,`BEGIN;${auth}SELECT ${call(competing)};COMMIT;`);
 assert.notEqual(different.status,0);assert.match(different.stderr,/55P03/);assert.match(different.stderr,/FOR UPDATE/);
 transcript.push({case:'different-key-overlap',sqlState:'55P03',lock:'tournament-row',committed:false});
 phase='commit-a';session.stdin.end("COMMIT;SELECT 'WRITER_A_COMMITTED';\n");assert.equal(await done,0,errors);assert.ok(output.includes('WRITER_A_COMMITTED'));
 phase='same-key-recovery';
 const replay=JSON.parse(sql(clone,`BEGIN;${auth}SELECT ${call(intent)};COMMIT;`));assert.deepEqual(replay,first);
 const receipt=JSON.parse(sql(clone,`BEGIN;${auth}SELECT public.get_tournament_results_finalization_receipt_v1(${literal(intent)});ROLLBACK;`));
 assert.deepEqual(receipt,{ok:true,outcome:'recorded',result:first});
 transcript.push({case:'same-key-recovery',sameResult:true,receiptMatches:true});
 phase='different-key-after-commit';const late=raw(clone,`BEGIN;${auth}SELECT ${call(competing)};COMMIT;`);assert.notEqual(late.status,0);assert.match(late.stderr,/official_results_immutable/);
 transcript.push({case:'different-key-after-commit',error:'official_results_immutable',committed:false});
 const state=JSON.parse(sql(clone,`SELECT jsonb_build_object('receiptCount',(SELECT count(*) FROM floor_private.tournament_results_receipts424),'places',(SELECT jsonb_agg(jsonb_build_object('id',id,'place',finished_place) ORDER BY finished_place) FROM public.tournament_entries WHERE tournament_id='${tour}'),'competingReceipts',(SELECT count(*) FROM floor_private.tournament_results_receipts424 WHERE request_id='${competing.request_id}'))`));
 assert.equal(state.receiptCount,1);assert.equal(state.competingReceipts,0);assert.deepEqual(state.places.map(p=>p.id),view.review.ordered_entry_ids);assert.deepEqual(state.places.map(p=>p.place),[1,2,3]);
 const after={sourceGame:gameProof(source),sourceCatalog:catalogProof(source),cloneGame:gameProof(clone),cloneCatalog:catalogProof(clone)};assert.deepEqual(after,before);
 result={kind:'EXPLICIT_FLOOR_TWO_LIVE_POSTGRES_SESSIONS_SCOPED_PASS',updated:new Date().toISOString(),clone,source,transcript,result:first,state,before,after,canonicalLockTimeoutMs:250,sourceAndProtectedGameMoneyCatalogUnchanged:true,qualification:false,productionChanged:false,limits:'Owned local PostgreSQL clone with synthetic participants/caller claims and actual API locks/commits. Not real AuthHTTP,UI,fullpaidjourney or hosted/capacity proof. A is intentionally held open after the function returns;B overlaps under the unchanged250ms lock budget. Clone retained,not reseeded.'};
 phase='passed';
}catch(error){failure=String(error.message);throw error;}
finally{
 if(!terminal&&!session.stdin.writableEnded){session.stdin.end('ROLLBACK;\n');await done;}
 writeFileSync(evidence,JSON.stringify(result??{kind:'EXPLICIT_FLOOR_TWO_SESSION_FAILURE',updated:new Date().toISOString(),clone,phase,failure,transcript,qualification:false,productionChanged:false},null,2)+'\n');
}
console.log(JSON.stringify({phase,clone,receiptCount:result.state.receiptCount,cases:transcript.length,evidence}));
