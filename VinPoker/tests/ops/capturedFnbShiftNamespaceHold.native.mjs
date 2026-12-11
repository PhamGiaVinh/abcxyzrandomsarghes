import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

assert.equal(process.env.VINPOKER_FNB_SHIFT_NAMESPACE_HOLD_NATIVE,'owned-v07-x-only');
const root=fileURLToPath(new URL('../../',import.meta.url)),env={...process.env,PGHOST:'127.0.0.1',PGPORT:'5669',PGUSER:'postgres',PGDATABASE:'vinpoker_owned_v07_quote_20261211x',PGCONNECT_TIMEOUT:'5'};
for(const k of['PGPASSWORD','PGHOSTADDR','PGOPTIONS','PGSERVICE','PGSERVICEFILE','DATABASE_URL','SUPABASE_DB_URL'])delete env[k];
const run=input=>spawnSync('D:/tools/PostgreSQL-17.11/bin/psql.exe',['-w','-X','-qAt','-v','ON_ERROR_STOP=1'],{env,input,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:2e6});
function sql(input){const r=run(input);assert.equal(r.status,0,(r.stderr.match(/(?:ERROR|FATAL):[^\r\n]+/)||['Native failure; fixture details suppressed'])[0]);return r.stdout.trim();}
assert.equal(sql('SHOW data_directory'),'/tmp/vinpoker-v11-load-c-20261211/pgdata');assert.equal(sql("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-v07-quote-20261211x');
assert.equal(sql("SELECT count(*)FROM pg_extension WHERE extname IN('pg_net','http','pg_cron')"),'0');
const read=p=>readFileSync(root+p,'utf8').replace(/\r\n?/g,'\n');
const file=read('supabase/maintenance/fnb_cash_shift_captured_namespace_hold_v1.sql');assert.equal((file.match(/^BEGIN;$/gm)||[]).length,1);assert.equal((file.match(/^COMMIT;$/gm)||[]).length,1);const hold=file.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,'');
const catalogSql='SELECT md5(jsonb_agg(to_jsonb(p)ORDER BY p.oid)::text)FROM pg_proc p',catalogBefore=sql(catalogSql);
const factsSql="SELECT md5(jsonb_agg(jsonb_build_array(n.nspname,c.relname,(xpath('/row/h/text()',query_to_xml(format('SELECT md5(coalesce(jsonb_agg(to_jsonb(t)ORDER BY to_jsonb(t)::text)::text,''[]''))AS h FROM %I.%I t',n.nspname,c.relname),false,true,'')))[1]::text)ORDER BY n.nspname,c.relname)::text)FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN('r','p')AND n.nspname IN('public','floor_private','auth')",factsBefore=sql(factsSql),cases=[];
const unchanged=()=>assert.equal(sql(catalogSql),catalogBefore);
function refused(name,text){const r=run('SET default_transaction_read_only=off;BEGIN;\n'+text+'\nROLLBACK;');assert.equal(r.status,3,name);assert.ok(r.stderr.includes('captured_fnb_shift_hold_parent_drift'),name);unchanged();cases.push(name);}
refused('repeat HOLD refused',hold+'\n'+hold);
refused('wrong installer refused','SET LOCAL ROLE service_role;\n'+hold);
refused('read authority drift refused','GRANT EXECUTE ON FUNCTION public.fnb_get_shift_report(uuid)TO anon;\n'+hold);
refused('unknown API overload refused',"CREATE FUNCTION public.fnb_open_shift_v2(text)RETURNS jsonb LANGUAGE sql AS $$SELECT '{}'::jsonb$$;\n"+hold);
const fixture=JSON.parse(readFileSync(process.argv[2],'utf8')),bindings={club:fixture.ids.clubA,owner:fixture.actors.owner,cashier:fixture.actors.cashierA,foreign:fixture.actors.cashierB};assert.ok(Object.values(bindings).every(x=>/^[0-9a-f-]{36}$/.test(x)));
const literal=s=>"'"+s.replaceAll("'","''")+"'",settings=Object.entries(bindings).map(([k,v])=>`SELECT set_config('test.fnb.namespace.${k}',${literal(v)},true);`).join('\n');
const observe="SELECT jsonb_build_object('shifts',(SELECT jsonb_agg(to_jsonb(x)ORDER BY id)FROM public.fnb_cashier_shifts x),'shiftEvents',(SELECT jsonb_agg(to_jsonb(x)ORDER BY order_id,kind)FROM floor_private.fnb_shift_order_events_v1 x),'intents',(SELECT jsonb_agg(to_jsonb(x)ORDER BY actor,request_id)FROM floor_private.fnb_shift_intents_v1 x),'jobs',(SELECT jsonb_agg(to_jsonb(x)ORDER BY id)FROM floor_private.fnb_print_jobs_v1 x),'orders',(SELECT jsonb_agg(to_jsonb(x)ORDER BY id)FROM public.fnb_orders x),'stock',(SELECT jsonb_agg(to_jsonb(x)ORDER BY id)FROM public.fnb_stock_movements x))";
const checks=`SELECT set_config('test.fnb.namespace.hold_facts',(${observe})::text,true);
${hold}
SET LOCAL ROLE authenticated;
DO $read_hold$DECLARE club uuid:=current_setting('test.fnb.namespace.club')::uuid;actor uuid:=current_setting('test.fnb.namespace.cashier')::uuid;shift_id uuid:=current_setting('test.fnb.namespace.shift')::uuid;BEGIN
 ASSERT public.fnb_get_shift_report(shift_id)::text=current_setting('test.fnb.namespace.frozen_report');
 PERFORM public.fnb_get_shift_intent_v1(club,'TEST read after HOLD',actor);
 BEGIN PERFORM public.fnb_open_shift_v2(club,0,gen_random_uuid()::text,actor);RAISE EXCEPTION 'expected HOLD open denial';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.fnb_close_shift_v2(shift_id,27000,'TEST',gen_random_uuid()::text,actor);RAISE EXCEPTION 'expected HOLD close denial';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.fnb_cancel_shift_intent_v1(club,'open',NULL,0,NULL,gen_random_uuid()::text,actor);RAISE EXCEPTION 'expected HOLD cancel denial';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 ASSERT NOT has_table_privilege('authenticated','public.fnb_cashier_shifts','INSERT,UPDATE,DELETE');END $read_hold$;
RESET ROLE;
DO $facts$BEGIN ASSERT(${observe})::text=current_setting('test.fnb.namespace.hold_facts');END $facts$;
SELECT 'FNB_SHIFT_NAMESPACE_HOLD_RETAINS_FROZEN_HISTORY_READS_AND_PAID_PRINT_PROOF';`;
const r=run('SET default_transaction_read_only=off;BEGIN;\n'+settings+'\n'+read('tests/cashier/fnbShiftNamespace.case.sql')+'\n'+checks+'\nROLLBACK;');assert.equal(r.status,0,(r.stderr.match(/(?:ERROR|FATAL):[^\r\n]+/)||['Native HOLD failure; fixture details suppressed'])[0]);assert.ok(r.stdout.includes('FNB_SHIFT_NAMESPACE_HOLD_RETAINS_FROZEN_HISTORY_READS_AND_PAID_PRINT_PROOF'));unchanged();assert.equal(sql(factsSql),factsBefore);cases.push('same quote-paid orders/frozen shift/events/intents/print-job retained, report/intent reads available, mutation APIs and table writes denied');cases.push('all public/floor_private/Auth table facts and complete function catalog restored');
console.log(JSON.stringify({kind:'OWNED_CAPTURED_FNB_SHIFT_NAMESPACE_HOLD',cases:cases.length,passed:cases,allRolledBack:true,productionChanged:false,qualification:'Native SQL claims on owned TEST; HOLD not permanently applied; no genuine Auth/browser/paper or concurrency claim'},null,2));
