import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const cli=fileURLToPath(new URL('./prepare-results-runtime-dependencies.mjs',import.meta.url));
test('preserves seven guarded migrations and both Floor patches in order and restricts fixture admission',()=>{
 const dir=mkdtempSync(join(tmpdir(),'ranking-dependencies-'));
 try{
  const output=join(dir,'results-runtime-dependencies.sql'),r=spawnSync(process.execPath,[cli,output],{encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
  const receipt=JSON.parse(r.stdout),sql=readFileSync(output,'utf8');
  assert.deepEqual(receipt.sources.map(item=>item.file),[
   'migrations/20270128000123_tournament_close_official_results_v1.sql',
   'migrations/20270128000180_tournament_finalizer_one_survivor_v1.sql',
   'migrations/20270128000181_tournament_finalizer_serialization_v1.sql',
   'migrations/20270128000182_tournament_finalizer_server_only_v1.sql',
   'migrations/20270128000296_manual_ranking_review_v1.sql',
   'pending-migrations/20270128000424_tournament_results_handoff_v1.sql',
   'pending-migrations/20270128000425_tournament_results_readiness_handoff_v1.sql',
   'pending-migrations/20261210181248_ranking_review_floor_scope_v1.sql',
   'pending-migrations/20261210205643_results_explicit_floor_scope_v1.sql',
  ]);
  assert.equal(receipt.productionChanged,false);assert.equal(receipt.qualification,false);
  assert.ok(sql.includes("current_setting('vinpoker.isolated_results_fixture',true) IS DISTINCT FROM 'current-auth-ranking-425'"));
  assert.ok(sql.includes("RAISE EXCEPTION 'ranking_dependencies_require_unadmitted_owned_fixture'"));
  let offset=0;
  for(const item of receipt.sources){
   const original=readFileSync(new URL('../../supabase/'+item.file,import.meta.url),'utf8').replace(/\r\n?/g,'\n');
   assert.equal(item.sha256LF,createHash('sha256').update(original).digest('hex'));
   const at=sql.indexOf(original,offset);assert.ok(at>=offset,`original guard/body/transaction changed:${item.file}`);offset=at+original.length;
  }
  assert.notEqual(spawnSync(process.execPath,[cli,output]).status,0,'must not overwrite a prepared package');
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('rejects relative and unrelated output paths before writing',()=>{
 for(const output of ['results-runtime-dependencies.sql',join(tmpdir(),'other.sql')])assert.notEqual(spawnSync(process.execPath,[cli,output]).status,0);
});
