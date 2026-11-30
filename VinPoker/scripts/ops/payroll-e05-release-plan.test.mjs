import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, resolve} from 'node:path';
import {preparePayrollRelease, payrollPreflightSql} from './payroll-e05-release-plan.mjs';

const root=resolve(import.meta.dirname,'../..');
const manifestPath='scripts/ops/payroll-e05-release-manifest.json';
function fixture(fn){
  const target=mkdtempSync(resolve(tmpdir(),'payroll-e05-package-'));
  try{
    const manifest=JSON.parse(readFileSync(resolve(root,manifestPath)));
    for(const file of [manifestPath,...manifest.migrations.flatMap(x=>[x.path,x.reviewedPendingPath])]){
      mkdirSync(dirname(resolve(target,file)),{recursive:true});
      writeFileSync(resolve(target,file),readFileSync(resolve(root,file)));
    }
    fn(target,manifest);
  }finally{rmSync(target,{recursive:true,force:true});}
}
test('qualifies the twelve exact forward migrations without enabling apply',()=>{
  const result=preparePayrollRelease(root);
  assert.equal(result.migrations.length,12);
  assert.equal(result.applyEnabled,false);
  assert.equal(result.migrations[0].version,'20270128000356');
  assert.equal(result.migrations.at(-1).version,'20270128000367');
});
test('rejects altered active SQL, missing files and changed reviewed pending source',()=>{
  for(const field of ['path','reviewedPendingPath'])fixture((target,m)=>{
    writeFileSync(resolve(target,m.migrations[0][field]),'SELECT 1;');
    assert.throws(()=>preparePayrollRelease(target),/SQL differs/);
  });
  fixture((target,m)=>{rmSync(resolve(target,m.migrations[0].path));assert.throws(()=>preparePayrollRelease(target));});
});
test('rejects changed manifest, reordered entries, extra entries and path traversal',()=>{
  for(const mutate of [m=>{m.applyEnabled=true;},m=>m.migrations.reverse(),m=>m.migrations.push(m.migrations[0]),m=>{m.migrations[0].path='../outside.sql';}])fixture((target,m)=>{
    mutate(m);writeFileSync(resolve(target,manifestPath),JSON.stringify(m,null,2)+'\n');
    assert.throws(()=>preparePayrollRelease(target),/manifest differs/);
  });
});
test('preflight is read-only and includes full affected-table policies and raw function fingerprints',()=>{
  const sql=payrollPreflightSql(preparePayrollRelease(root));
  assert.match(sql,/BEGIN READ ONLY/);
  assert.match(sql,/all_table_policies/);
  for(const section of ['all_scoped_constraints','all_scoped_triggers','all_scoped_indexes','column_acl','raw_acl','grantor','is_grantable'])assert.ok(sql.includes(section),section);
  assert.match(sql,/md5\(p.prosrc\)/);
  assert.match(sql,/pg_get_functiondef/);
  assert.match(sql,/ROLLBACK;/);
  assert.match(sql,/candidate_ledger/);
  assert.match(sql,/supabase_migrations.schema_migrations/);
  assert.match(sql,/20261119093017/);
  assert.match(sql,/20270128000367/);
  assert.doesNotMatch(sql,/INSERT INTO|CREATE OR REPLACE|ALTER TABLE|UPDATE public|DELETE FROM/i);
});
