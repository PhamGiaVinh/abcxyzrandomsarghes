import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

assert.equal(process.env.VINPOKER_FNB_SHIFT_NAMESPACE_NATIVE,'owned-v07-x-only');
const root=fileURLToPath(new URL('../../',import.meta.url));
const env={...process.env,PGHOST:'127.0.0.1',PGPORT:'5669',PGUSER:'postgres',PGDATABASE:'vinpoker_owned_v07_quote_20261211x',PGCONNECT_TIMEOUT:'5'};
for(const k of ['PGPASSWORD','PGHOSTADDR','PGOPTIONS','PGSERVICE','PGSERVICEFILE','DATABASE_URL','SUPABASE_DB_URL'])delete env[k];
const read=p=>readFileSync(root+p,'utf8').replace(/\r\n?/g,'\n');
function run(input){return spawnSync('D:/tools/PostgreSQL-17.11/bin/psql.exe',['-w','-X','-qAt','-v','ON_ERROR_STOP=1'],{env,input,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:2e6});}
function sql(input){const r=run(input);assert.equal(r.status,0,(r.stderr.match(/(?:ERROR|FATAL):[^\r\n]+/)||['Native SQL failed; fixture details suppressed'])[0]);return r.stdout.trim();}
assert.equal(sql('SHOW data_directory'),'/tmp/vinpoker-v11-load-c-20261211/pgdata');
assert.equal(sql("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-v07-quote-20261211x');
assert.equal(sql("SELECT count(*)FROM pg_extension WHERE extname IN('pg_net','http','pg_cron')"),'0');
function inside(text){assert.equal((text.match(/^BEGIN;$/gm)||[]).length,1);assert.equal((text.match(/^COMMIT;$/gm)||[]).length,1);return text.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,'');}
const candidate=inside(read('supabase/pending-migrations/20261211162254_captured_fnb_cash_shift_namespace_v1.sql'));
const original=inside(read('supabase/migrations/20270128000279_fnb_cash_shift_integrity_v1.sql'));
const quote=inside(read('supabase/pending-migrations/20261209010107_fnb_payment_quote_v1.sql'));
const catalogSql='SELECT md5(jsonb_agg(to_jsonb(p)ORDER BY p.oid)::text)FROM pg_proc p',before=sql(catalogSql);
const factsSql="SELECT md5(jsonb_agg(jsonb_build_array(n.nspname,c.relname,(xpath('/row/h/text()',query_to_xml(format('SELECT md5(coalesce(jsonb_agg(to_jsonb(t)ORDER BY to_jsonb(t)::text)::text,''[]''))AS h FROM %I.%I t',n.nspname,c.relname),false,true,'')))[1]::text)ORDER BY n.nspname,c.relname)::text)FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN('r','p')AND n.nspname IN('public','floor_private','auth')";
const factsBefore=sql(factsSql),cases=[];
const unchanged=()=>{assert.equal(sql(catalogSql),before);assert.equal(sql("SELECT to_regclass('public.fnb_cashier_shifts')IS NULL"),'t');};
function failure(name,input,message='captured_fnb_shift_parent_drift'){
 const r=run('SET default_transaction_read_only=off;BEGIN;\n'+input+'\nROLLBACK;');assert.equal(r.status,3,name);assert.ok(r.stderr.includes(message),name+': expected guarded rejection');unchanged();cases.push(name);
}
function success(name,input){const r=run('SET default_transaction_read_only=off;BEGIN;\n'+input+'\nROLLBACK;');const location=(r.stderr.match(/CONTEXT:\s+PL\/pgSQL function[^\r\n]*/g)||[]).join('; ');assert.equal(r.status,0,name+': '+(r.stderr.match(/(?:ERROR|FATAL):[^\r\n]+/)||['Native failure; details suppressed'])[0]+' '+location);unchanged();cases.push(name);return r.stdout.trim();}
failure('original279 cannot be replayed onto current writers',original,'fnb279_predecessor_drift');
success('current captured namespace installs without modifying money writers',candidate);
failure('namespace replay refused',candidate+'\n'+candidate,'fnb279_namespace_or_legacy_shift_drift');
const expected=JSON.parse(candidate.match(/\$expected\$(.*?)\$expected\$/s)[1]);assert.equal(expected.length,4);
const literal=s=>"'"+s.replaceAll("'","''")+"'";
for(const row of expected){
 const sig=literal(row.signature);
 failure(row.signature+' body drift refused',`DO $drift$DECLARE d text;b text;BEGIN SELECT pg_get_functiondef(oid),prosrc INTO STRICT d,b FROM pg_proc WHERE oid=${sig}::regprocedure;EXECUTE replace(d,b,b||chr(10)||'-- TEST body drift');END $drift$;\n`+candidate);
 failure(row.signature+' owner drift refused','ALTER FUNCTION '+row.signature+' OWNER TO authenticator;\n'+candidate);
 failure(row.signature+' ACL drift refused','GRANT EXECUTE ON FUNCTION '+row.signature+' TO anon;\n'+candidate);
}
failure('private club gate authority drift refused','GRANT EXECUTE ON FUNCTION floor_private.fnb_cash_event_gate_v1(uuid)TO authenticated;\n'+candidate);
failure('private club gate body drift refused',"DO $drift$DECLARE d text;b text;BEGIN SELECT pg_get_functiondef(oid),prosrc INTO STRICT d,b FROM pg_proc WHERE oid='floor_private.fnb_cash_event_gate_v1(uuid)'::regprocedure;EXECUTE replace(d,b,b||chr(10)||'-- TEST gate drift');END $drift$;\n"+candidate);
failure('unknown writer overload refused',"CREATE FUNCTION public.fnb_mark_paid(text)RETURNS jsonb LANGUAGE sql AS $$SELECT '{}'::jsonb$$;\n"+candidate);
failure('installer identity refused','SET LOCAL ROLE service_role;\n'+candidate);
const fixture=JSON.parse(readFileSync(process.argv[2],'utf8'));
const bindings={club:fixture.ids.clubA,owner:fixture.actors.owner,cashier:fixture.actors.cashierA,foreign:fixture.actors.cashierB};
assert.ok(Object.values(bindings).every(x=>/^[0-9a-f-]{36}$/.test(x)));
const settings=Object.entries(bindings).map(([k,v])=>`SELECT set_config('test.fnb.namespace.${k}',${literal(v)},true);`).join('\n');
const output=success('current quote stale/reload/collect/retry -> shift conservation -> same paid print snapshot, no-open gap, frozen history and tenant denial',candidate+'\n'+quote+'\n'+settings+'\n'+read('tests/cashier/fnbShiftNamespace.case.sql'));
assert.ok(output.includes('FNB_SHIFT_NAMESPACE_QUOTE_PRINT_PASS'));
assert.equal(sql(factsSql),factsBefore);cases.push('all public/floor_private/Auth table facts restored after every rollback trial');
console.log(JSON.stringify({kind:'OWNED_CURRENT_CAPTURED_FNB_SHIFT_NAMESPACE',cases:cases.length,passed:cases,original279Unchanged:true,moneyWritersUnchanged:true,allRolledBack:true,productionChanged:false,qualification:'Native SQL claims/current session records and counter quote v1 only; no genuine Auth/HTTP/browser/paper, concurrency or complete v3/bank composition claim'},null,2));
