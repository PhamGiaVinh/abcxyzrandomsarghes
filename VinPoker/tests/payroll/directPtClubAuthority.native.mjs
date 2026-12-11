import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
assert.equal(process.env.VINPOKER_DIRECT_PT_NATIVE,'owned-canonical64i-only');
const root=fileURLToPath(new URL('../../',import.meta.url)),env={...process.env,PGHOST:'127.0.0.1',PGPORT:'5659',PGUSER:'postgres',PGDATABASE:'postgres',PGCONNECT_TIMEOUT:'3'};for(const k of ['PGPASSWORD','PGHOSTADDR','PGOPTIONS','PGSERVICE','PGSERVICEFILE','DATABASE_URL','SUPABASE_DB_URL'])delete env[k];
function sql(input){const r=spawnSync('D:/tools/PostgreSQL-17.11/bin/psql.exe',['-w','-X','-qAt','-v','ON_ERROR_STOP=1'],{env,input,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024});assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
assert.equal(sql('SHOW data_directory'),'/tmp/vinpoker-full-journey-canonical64i-20261211/data');assert.equal(sql("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-native-full-journey-canonical64i-20261211');assert.equal(sql('SELECT count(*)FROM ops_canonical64_i.source_receipts'),'30');assert.equal(sql('SELECT count(*)FROM auth.users'),'0');assert.equal(sql("SELECT md5(pg_get_functiondef('public.pay_part_time_balance(uuid,text,text,text,text)'::regprocedure))"),'bc7120640b44d071cf2025259dd788d0');assert.equal(sql("SELECT count(*)FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='net'"),'0');assert.equal(sql("SELECT count(*)FROM pg_extension WHERE extname IN('pg_net','http','pg_cron')"),'0');
const factsSql=`SELECT jsonb_agg(jsonb_build_array(n.nspname,c.relname,(xpath('/row/h/text()',query_to_xml(format('SELECT md5(coalesce(jsonb_agg(to_jsonb(t)ORDER BY to_jsonb(t)::text)::text,''[]''))AS h FROM %I.%I t',n.nspname,c.relname),false,true,'')))[1]::text)ORDER BY n.nspname,c.relname)FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN('r','p')AND n.nspname NOT LIKE 'pg_%'AND n.nspname<>'information_schema'`,before=sql(factsSql),fixture=readFileSync(root+'tests/payroll/capturedPayrollClub.fixture.sql','utf8');
const setup=`
INSERT INTO public.dealers(id,club_id,full_name,employment_type,status,hourly_rate_vnd)SELECT ('de365000-0000-4000-8000-00000000000'||i)::uuid,'cb363000-0000-4000-8000-000000000001','Native direct PT TEST '||i,'part_time','active',50000 FROM generate_series(1,3)i;
INSERT INTO public.dealer_pt_wage_rate_history(dealer_id,hourly_rate_vnd,pt_eligible,effective_from)SELECT ('de365000-0000-4000-8000-00000000000'||i)::uuid,50000,true,now()-interval '3 hours'FROM generate_series(1,3)i;
INSERT INTO public.dealer_attendance(dealer_id,status,check_in_time,check_out_time,total_worked_minutes_today)SELECT ('de365000-0000-4000-8000-00000000000'||i)::uuid,'checked_out',now()-interval '2 hours',now()-interval '1 hour',60 FROM generate_series(1,3)i;
INSERT INTO public.dealer_payroll(dealer_id,club_id,period_id,employment_type)VALUES('de365000-0000-4000-8000-000000000002','cb363000-0000-4000-8000-000000000001','eb363000-0000-4000-8000-000000000001','part_time');
DO $balance$BEGIN ASSERT(public._pt_wage_balance('de365000-0000-4000-8000-000000000001')->>'balance_vnd')::bigint=50000,'one hour must accrue50000';END $balance$;
SET LOCAL ROLE authenticated;
DO $actors$DECLARE i integer;a jsonb;b jsonb;msg text;BEGIN
 FOR i IN 2..5 LOOP
  IF i<>4 THEN
   PERFORM set_config('request.jwt.claim.sub','ab363000-0000-4000-8000-00000000000'||i,true);
   BEGIN PERFORM public.pay_part_time_balance('de365000-0000-4000-8000-000000000001','cash',NULL,'native365:forbidden:'||i);RAISE EXCEPTION 'foreign/global/accountant paid';EXCEPTION WHEN insufficient_privilege THEN GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;ASSERT msg='forbidden';END;
  END IF;
 END LOOP;
 PERFORM set_config('request.jwt.claim.sub','ab363000-0000-4000-8000-000000000001',true);
 BEGIN PERFORM public.pay_part_time_balance('de365000-0000-4000-8000-000000000002','cash',NULL,'native365:monthly');RAISE EXCEPTION 'monthly overlap paid';EXCEPTION WHEN invalid_parameter_value THEN GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;ASSERT msg='PT_LEGACY_MONTHLY_OVERLAP_REQUIRES_REVIEW';END;
 a:=public.pay_part_time_balance('de365000-0000-4000-8000-000000000001','cash',NULL,'native365:owner');ASSERT(a->>'amount_vnd')::bigint=50000 AND(a->>'idempotent')::boolean=false;
 b:=public.pay_part_time_balance('de365000-0000-4000-8000-000000000001','cash',NULL,'native365:owner');ASSERT(b->>'idempotent')::boolean=true AND b->>'payment_id'=a->>'payment_id'AND b->>'amount_vnd'=a->>'amount_vnd'AND b->>'covered_from'=a->>'covered_from'AND b->>'covered_to'=a->>'covered_to'AND b->>'paid_at'=a->>'paid_at';
 BEGIN PERFORM public.pay_part_time_balance('de365000-0000-4000-8000-000000000001','cash',NULL,'native365:new-key');RAISE EXCEPTION 'zero balance paid';EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;ASSERT msg='Balance is zero';END;
 PERFORM set_config('request.jwt.claim.sub','ab363000-0000-4000-8000-000000000004',true);
 a:=public.pay_part_time_balance('de365000-0000-4000-8000-000000000003','cash',NULL,'native365:cashier');ASSERT(a->>'amount_vnd')::bigint=50000;
END $actors$;RESET ROLE;
DO $integrity$DECLARE msg text;BEGIN
 ASSERT(SELECT count(*)=2 AND sum(amount_vnd)=100000 FROM public.dealer_pt_wage_payments);
 ASSERT(public._pt_wage_balance('de365000-0000-4000-8000-000000000001')->>'balance_vnd')::bigint=0;
 ASSERT(public._pt_wage_balance('de365000-0000-4000-8000-000000000003')->>'balance_vnd')::bigint=0;
 ASSERT(SELECT count(*)=0 FROM public.dealer_pt_wage_payments WHERE dealer_id='de365000-0000-4000-8000-000000000002');
 BEGIN UPDATE public.dealer_pt_wage_payments SET amount_vnd=amount_vnd+1;RAISE EXCEPTION 'paid amount changed';EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;ASSERT msg ILIKE '%immutable%','payment mutation not rejected as immutable';END;
 ASSERT(SELECT sum(amount_vnd)=100000 FROM public.dealer_pt_wage_payments);
END $integrity$;
SELECT jsonb_build_object('payments',count(*),'sumVnd',sum(amount_vnd))FROM public.dealer_pt_wage_payments;
`;
const result=JSON.parse(sql('BEGIN;'+fixture+'\n'+setup+'ROLLBACK;'));assert.deepEqual(result,{payments:2,sumVnd:100000});assert.equal(sql(factsSql),before);console.log(JSON.stringify({kind:'OWNED_NATIVE_NONZERO_DIRECT_PT365',result,passed:['foreign owner/global club_admin/accountant denied','monthly PT overlap denies before payment','owner one-hour50000 payout','same-key durable payment replay without second write','different-key zero balance refuses second payment','same-club cashier one-hour50000 payout','100000 conserved across two payments and zero remaining balances','paid payment immutable even to direct owner UPDATE','all fixtures/payments/audit rows rollback; all non-system facts unchanged'],fixtureRolledBack:true,productionChanged:false,qualification:false,limits:'Actual native SQL with synthetic actors and rate-history/attendance fixtures; no genuine Auth/browser, cash drawer handoff or full final composed payroll qualification.'},null,2));
