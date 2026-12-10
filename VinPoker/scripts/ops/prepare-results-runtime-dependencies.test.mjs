import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const cli=fileURLToPath(new URL('./prepare-results-runtime-dependencies.mjs',import.meta.url));
test('preserves all seven original guarded migrations in order and restricts fixture admission',()=>{
 const dir=mkdtempSync(join(tmpdir(),'ranking-dependencies-'));
 try{
  const output=join(dir,'results-runtime-dependencies.sql'),r=spawnSync(process.execPath,[cli,output],{encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
  const receipt=JSON.parse(r.stdout),sql=readFileSync(output,'utf8');
  assert.equal(receipt.sources.length,7);assert.equal(receipt.productionChanged,false);assert.equal(receipt.qualification,false);
  assert.ok(sql.includes("current_setting('vinpoker.isolated_results_fixture',true) IS DISTINCT FROM 'current-auth-ranking-425'"));
  assert.ok(sql.includes("RAISE EXCEPTION 'ranking_dependencies_require_unadmitted_owned_fixture'"));
  let offset=0;
  for(const item of receipt.sources){
   const original=readFileSync(new URL('../../supabase/'+item.file,import.meta.url),'utf8').replace(/\r\n?/g,'\n');
   const at=sql.indexOf(original,offset);assert.ok(at>=offset,`original guard/body/transaction changed:${item.file}`);offset=at+original.length;
  }
  assert.notEqual(spawnSync(process.execPath,[cli,output]).status,0,'must not overwrite a prepared package');
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('rejects relative and unrelated output paths before writing',()=>{
 for(const output of ['results-runtime-dependencies.sql',join(tmpdir(),'other.sql')])assert.notEqual(spawnSync(process.execPath,[cli,output]).status,0);
});
