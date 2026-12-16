import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {verifyQualificationOrder} from '../../scripts/ops/canonical64-source-order.mjs';

const load=()=>JSON.parse(readFileSync(new URL('../../scripts/ops/canonical64-source-package.manifest.json',import.meta.url),'utf8'));

test('accepts the frozen order with rekeyed finance versions',()=>{
  assert.doesNotThrow(()=>verifyQualificationOrder(load()));
});

for(const [name,change] of [
  ['pending ID sort',m=>m.canonical64.sort((a,b)=>a.version.localeCompare(b.version))],
  ['swapped unchanged inputs',m=>m.canonical64.splice(10,2,...m.canonical64.slice(10,12).reverse())],
  ['substituted SQL digest',m=>{m.canonical64[40].normalizedSqlSha256='0'.repeat(64);}],
  ['changed origin',m=>{m.originalQualification.ordered64ReportSha256='0'.repeat(64);}],
]){
  test('rejects '+name,()=>{
    const manifest=load();
    change(manifest);
    assert.throws(()=>verifyQualificationOrder(manifest),/qualification/);
  });
}
