// Rollback-only integration against the explicitly identified, owned PG17 fixture.
// Existing Auth-created session supplies native claims; this is not HTTP/browser proof.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
assert.equal(process.env.VINPOKER_NATIVE_EXPENSE_REPORT,'1');
for(const [k,v]of Object.entries({PGHOST:'127.0.0.1',PGPORT:'5589',PGUSER:'postgres',PGDATABASE:'vinpoker_v09_forecast_20261209ab'}))assert.equal(process.env[k],v);
for(const k of ['PGHOSTADDR','PGSERVICE','PGSERVICEFILE','PGOPTIONS'])assert.ok(!process.env[k]);
const index=process.argv.indexOf('--out');assert(index>=0&&process.argv[index+1]);const output=resolve(process.argv[index+1]);assert(!existsSync(output));
function run(input){return spawnSync(process.env.VINPOKER_NATIVE_PSQL||'psql',['-X','-qAt','-v','ON_ERROR_STOP=1'],{input,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4e6,env:process.env});}
function sql(input){const r=run(input);assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
assert.equal(sql("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-v09-forecast-app-20261209');
assert.equal(sql("SELECT current_setting('server_version_num')::int/10000"),'17');
assert.equal(sql("SELECT to_regnamespace('net')IS NULL AND NOT EXISTS(SELECT FROM pg_extension WHERE extname='pg_net')"),'t');
assert.equal(sql("SELECT count(*)FROM pg_trigger WHERE tgrelid IN('public.club_expenses'::regclass,'public.club_expense_requests'::regclass,'public.club_expense_request_events'::regclass)AND NOT tgisinternal"),'0');
const club='4b414320-ad34-47f2-9b5b-08fe6dd40dda',owner='937580a1-6388-400c-9f32-ea588c624564';
const fingerprint=()=>sql("SELECT md5(coalesce((SELECT jsonb_agg(to_jsonb(e)ORDER BY id)::text FROM public.club_expenses e),'[]')||coalesce((SELECT jsonb_agg(to_jsonb(q)ORDER BY id)::text FROM public.club_expense_requests q),'[]')||coalesce((SELECT jsonb_agg(to_jsonb(e)ORDER BY request_id,revision)::text FROM public.club_expense_request_events e),'[]'))");
const before=fingerprint(),r=run(`BEGIN;SET LOCAL statement_timeout='15s';
DO $$ BEGIN ASSERT(SELECT owner_id='${owner}'FROM public.clubs WHERE id='${club}');
PERFORM set_config('request.jwt.claim.sub','${owner}',true);
PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','${owner}','role','authenticated','is_anonymous',false,'exp',extract(epoch FROM clock_timestamp())+600,'session_id',(SELECT id FROM auth.sessions WHERE user_id='${owner}'AND(not_after IS NULL OR not_after>clock_timestamp())ORDER BY created_at DESC LIMIT 1))::text,true);END $$;
SET LOCAL ROLE authenticated;
DO $$ DECLARE request_id uuid:=gen_random_uuid();intent uuid:=gen_random_uuid();baseline jsonb;result jsonb;receipt jsonb;replay jsonb;BEGIN
 baseline:=public.get_club_finance_summary_v2(current_date,current_date,'${club}');
 result:=public.submit_club_expense_request_v1('${club}',request_id,'supplies',50000,clock_timestamp(),'LOCAL TEST V11 current integration rollback');ASSERT result->>'state'='submitted';
 result:=public.review_club_expense_request_v1('${club}',request_id,1,gen_random_uuid(),'approved','');ASSERT result->>'state'='approved';
 result:=public.get_club_finance_summary_v2(current_date,current_date,'${club}');ASSERT result=baseline,'approval altered report';
 receipt:=public.record_approved_club_expense_v1('${club}',request_id,2,intent,'cash',true);ASSERT receipt->>'state'='recorded';
 replay:=public.record_approved_club_expense_v1('${club}',request_id,2,intent,'cash',true);ASSERT replay->>'expense_id'=receipt->>'expense_id'AND(replay->>'idempotent')::boolean;
 result:=public.get_club_finance_summary_v2(current_date,current_date,'${club}');
 ASSERT(result#>>'{cost,clubExpenses}')::bigint=(baseline#>>'{cost,clubExpenses}')::bigint+50000,'expense report delta';
 ASSERT(result->>'net')::numeric=(baseline->>'net')::numeric-50000,'net report delta';
 RAISE NOTICE 'V11_REPORT_PROBE approved_no_booking one_replayed_expense cost_plus50000 net_minus50000';
END $$;ROLLBACK;`),after=fingerprint();
const passed=r.status===0&&before===after&&r.stderr.includes('V11_REPORT_PROBE');
writeFileSync(output,JSON.stringify({kind:'EXPENSE_REQUEST_CURRENT_NATIVE_REPORT',observedAt:new Date().toISOString(),production:false,database:process.env.PGDATABASE,exit:r.status,passed,protectedBefore:before,protectedAfter:after,stderr:r.stderr,scope:'Native rollback probe only. Existing Auth-created session, current request recorder and report. No durable commit, HTTP, browser, finance420 lineage or production claim.'},null,2));
assert(passed,r.stderr);console.log('PASS: approval books nothing; same-intent record returns one expense; report cost +50000 / net -50000; all rows restored by rollback.');
