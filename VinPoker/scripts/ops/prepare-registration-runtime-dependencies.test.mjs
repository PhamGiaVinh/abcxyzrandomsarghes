import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,existsSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {buildRegistrationRuntimeSql} from './prepare-registration-runtime-dependencies.mjs';

test('current registration bootstrap preserves original33 and the guarded receipt and leaderboard corrections in one transaction',()=>{
 const sql=buildRegistrationRuntimeSql();
 assert.equal((sql.match(/^BEGIN;$/gm)||[]).length,1);
 assert.equal((sql.match(/^COMMIT;$/gm)||[]).length,1);
 assert.match(sql,/isolated_current_registration_context_required/);
 assert.match(sql,/current_database\(\)<>'postgres'/);
 assert.match(sql,/EXISTS\(SELECT 1 FROM auth.users\)/);
 assert.match(sql,/manual_bank226_definition_drift/);
 assert.match(sql,/v04_registration_route_parent_or_namespace_drift/);
 assert.match(sql,/paid_projection139_initial_baseline_drift/);
 assert.match(sql,/v04_verified_bank_route_parent_or_namespace_drift/);
 assert.match(sql,/CREATE FUNCTION public.cashier_route_verified_intent_bank_v2/);
 assert(sql.includes('registration_notice_paid_reentry_parent_drift'),'paid re-entry receipt correction missing');
 assert(sql.includes('leaderboard_entry_generations_parent_drift'),'guarded leaderboard correction missing');
 assert(sql.indexOf('registration_notice_paid_reentry_parent_drift')<sql.indexOf('leaderboard_entry_generations_parent_drift'));
 assert.match(sql,/CREATE TABLE floor_private.table_mode_requests_v1/);
 assert(sql.indexOf('CREATE FUNCTION public.cashier_route_app_registration_v2')<sql.indexOf('-- BEGIN ORIGINAL 20270128000114'));
 assert.doesNotMatch(sql,/INSERT INTO supabase_migrations\.schema_migrations/);
});

test('source drift fails before producing SQL, including mode dependency drift',()=>{
 for(const target of ['20270128000113','20270128000013','20261210000000','20261209223616'])assert.throws(()=>buildRegistrationRuntimeSql(url=>{
  const raw=readFileSync(url,'utf8');return String(url).includes(target)?raw+'\n-- drift\n':raw;
 }),/source drift/);
});

test('CLI requires exact disposable output name and preserves prior output',t=>{
 const dir=mkdtempSync(join(tmpdir(),'registration-dependencies-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const entry=fileURLToPath(new URL('./prepare-registration-runtime-dependencies.mjs',import.meta.url));
 for(const args of [[],['relative.sql'],[join(dir,'other.sql')]])assert.notEqual(spawnSync(process.execPath,[entry,...args],{encoding:'utf8'}).status,0);
 const path=join(dir,'registration-runtime-dependencies.sql'),result=spawnSync(process.execPath,[entry,path],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);assert(existsSync(path));
 const before=readFileSync(path,'utf8');assert.notEqual(spawnSync(process.execPath,[entry,path],{encoding:'utf8'}).status,0);assert.equal(readFileSync(path,'utf8'),before);
});
