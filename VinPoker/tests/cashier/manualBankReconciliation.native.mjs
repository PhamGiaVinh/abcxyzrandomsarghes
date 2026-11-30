import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {createSePayWebhookNative} from './sepayWebhook.native.mjs';

// A manually confirmed incoming BANK transfer, followed by independent API
// verification and a duplicate event. Cash followed by another bank transfer
// represents two payments and is deliberately not substituted for this case.
assert.equal(process.env.VINPOKER_NATIVE_PAYOUT,'1');
const database='vinpoker_ops_cashier_integration_20261130';
const output=process.argv[2];
assert.match(output??'',/^D:[\\/]Quy-trinh-hud-scale-evidence[\\/]/i);
const quote=value=>"'"+String(value).replaceAll("'","''")+"'";
const sql=query=>execFileSync('wsl.exe',['-d','PokerVision-P16-4C-Eval','-u','postgres','--',
 '/usr/lib/postgresql/17/bin/psql','-XqAt','-h','/tmp','-p','5548','-d',database,'-v','ON_ERROR_STOP=1'],
 {input:query,encoding:'utf8',timeout:20000,maxBuffer:4000000}).trim();
assert.equal(sql('SHOW data_directory;'),'/tmp/vinpoker-l02-closed-20261126.eX6eAP');
assert.equal(sql('SELECT current_database();'),database);
assert.equal(sql("SELECT EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_net');"),'f');
const prior=process.argv[3]==='--resume'?JSON.parse(readFileSync(output,'utf8')):null;
const actor=prior?.fixture.actor??randomUUID(),player=prior?.fixture.player??randomUUID(),club=prior?.fixture.club??randomUUID();
for(const id of[actor,player,club])assert.match(id,/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i);
const service=query=>JSON.parse(sql(`BEGIN;SET LOCAL statement_timeout='8s';
 SET LOCAL request.jwt.claim.sub='';SET LOCAL request.jwt.claim.role='service_role';
 SET LOCAL request.jwt.claims='{"role":"service_role"}';
 SET LOCAL ROLE vinpoker_media_storage_admin_20261130;${query}COMMIT;`));
const caller=query=>JSON.parse(sql(`BEGIN;SET LOCAL statement_timeout='8s';
 SET LOCAL request.jwt.claim.sub=${quote(actor)};SET LOCAL request.jwt.claim.role='authenticated';
 SET LOCAL request.jwt.claims=${quote(JSON.stringify({sub:actor,role:'authenticated'}))};
 SET LOCAL ROLE authenticated;${query}COMMIT;`));
const receipt={production:false,database,actualPublicWriter:true,authUidReplaced:false,
 fixtureTransport:'real webhook handler with existing native SQL transport; verified API payload fixture',
 boundary:'manual bank confirmation after unverified webhook, before API verification; not bankless offline acknowledgement',
 fixture:{actor,player,club},cases:[]};
const saved=()=>writeFileSync(output,JSON.stringify(receipt,null,2)+'\n');
const sameRevenue=(after,before)=>{
 assert.ok(Number.isFinite(Date.parse(before.asOf))&&Number.isFinite(Date.parse(after.asOf)));
 assert.ok(Date.parse(after.asOf)>=Date.parse(before.asOf));
 const beforeFacts={...before},afterFacts={...after};delete beforeFacts.asOf;delete afterFacts.asOf;
 assert.deepEqual(afterFacts,beforeFacts);
};
try{
 if(prior){
  assert.equal(prior.production,false);assert.equal(prior.database,database);
  assert.equal(prior.result,'FAIL');assert.equal(prior.cases.length,2);
  const manual=prior.manualReceipt,registration=manual.payload.registration_id,bank=manual.payload.bank_transaction_id;
  assert.equal(manual.receipt.applied,100000);assert.equal(manual.receipt.surplus,0);
  const row=JSON.parse(sql(`SELECT to_jsonb(b) FROM public.bank_transactions b WHERE id=${quote(bank)};`));
  assert.equal(row.club_id,club);assert.equal(row.amount,100000);assert.equal(row.status,'matched');assert.ok(row.api_verified_at);
  const webhook=createSePayWebhookNative(service,{account:row.account_number,providerIds:new Set([row.provider_txn_id])});
  const response=await webhook(new Request('http://local.invalid/functions/v1/sepay-webhook/LOCAL_TEST_ROUTE',{
   method:'POST',headers:{'Content-Type':'application/json',Authorization:'Apikey LOCAL_TEST_WEBHOOK'},body:JSON.stringify({
    id:row.provider_txn_id,accountNumber:row.account_number,transferAmount:row.amount,transferType:row.transfer_type,
    content:row.content,transactionDate:new Date(Date.parse(row.occurred_at)+7*3600000).toISOString().slice(0,19).replace('T',' ')})}));
  assert.equal(response.status,200);
  const verified={provider_txn_id:row.provider_txn_id,account_number:row.account_number,amount:row.amount,
   transfer_type:row.transfer_type,content:row.content,occurred_at:row.occurred_at,raw_payload:{fixture:true}};
  assert.equal(service(`SELECT to_jsonb(public.sepay_ingest_verified_transactions(${quote(JSON.stringify([verified]))}::jsonb));`),0);
  assert.deepEqual(caller(`SELECT public.cashier_sepay_intent_v1('commit','confirm',${quote(bank)},${quote(registration)},NULL,
   ${quote(manual.request_id)},'{"bank_amount":100000,"total_pay":100000}'::jsonb);`).receipt,manual.receipt);
  const facts=JSON.parse(sql(`SELECT jsonb_build_object('movements',(SELECT count(*) FROM public.cashier_buyin_movements WHERE registration_id=${quote(registration)}),
   'amount',(SELECT sum(amount) FROM public.cashier_buyin_movements WHERE registration_id=${quote(registration)}),
   'applied',(SELECT sum(applied_amount) FROM public.cashier_buyin_movements WHERE registration_id=${quote(registration)}),
   'settlements',(SELECT count(*) FROM public.payment_settlements WHERE bank_transaction_id=${quote(bank)} AND outcome='manual_confirmed'),
   'entries',(SELECT count(*) FROM public.tournament_entries WHERE registration_id=${quote(registration)}),
   'receipts',(SELECT count(*) FROM public.seat_draw_receipts WHERE registration_id=${quote(registration)} AND status='issued'));`));
  assert.deepEqual(facts,{movements:1,amount:100000,applied:100000,settlements:1,entries:1,receipts:1});
  const after=JSON.parse(sql(`SELECT floor_private.tour_revenue_live_source_v1('${club}');`));sameRevenue(after,prior.revenueBefore);
  Object.assign(receipt,prior,{previousFailure:prior.error,result:'PASS',error:null,resumedWithoutNewPayment:true,facts,revenueAfter:after});
  receipt.cases.push('duplicate webhook/API and exact cashier retry preserve all financial and revenue facts; report observation clock advances');
  saved();console.log('MANUAL_BANK100K_API_MATCH_DUPLICATE_NATIVE_RESUME_PASS');
 }else{
 const functions=['public.cashier_sepay_intent_v1(text,text,uuid,uuid,text,uuid,jsonb)',
 'public.cashier_record_verified_bank_v1(uuid,boolean)','public.sepay_ingest_verified_transactions(jsonb)'];
 receipt.dependencies=JSON.parse(sql(`SELECT jsonb_agg(jsonb_build_object('identity',p.oid::regprocedure::text,
 'definition_md5_lf',md5(replace(pg_get_functiondef(p.oid),chr(13),'')),'acl',p.proacl::text))
 FROM pg_proc p WHERE p.oid IN (${functions.map(x=>quote(x)+'::regprocedure').join(',')});`));
 receipt.webhookSourceSha256=createHash('sha256').update(readFileSync('supabase/functions/sepay-webhook/index.ts')).digest('hex');
 sql(`BEGIN;INSERT INTO auth.users(id)VALUES('${actor}'),('${player}');
 INSERT INTO public.clubs(id,owner_id,name,region,status)VALUES('${club}','${actor}','Manual bank reconciliation TEST','TEST','approved');
 INSERT INTO public.club_cashiers(club_id,user_id)VALUES('${club}','${actor}');
 INSERT INTO public.club_dealer_controls(club_id,user_id)VALUES('${club}','${actor}');
 INSERT INTO public.cashier_tour_settings(club_id,enabled)VALUES('${club}',true);COMMIT;`);
 const config={name:'Manual bank100k TEST',start_time:new Date(Date.now()+3600000).toISOString(),
  buy_in:80000,rake_amount:20000,service_fee_amount:0,starting_stack:20000,game_type:'nlh',minutes_per_level:20,late_reg_close_level:6};
 const created=caller(`SELECT public.create_tournament_with_levels_v1('${club}',${quote(JSON.stringify(config))}::jsonb,
 '[{"level_number":1,"small_blind":100,"big_blind":200,"ante":0,"duration_minutes":20,"is_break":false}]', '${randomUUID()}','${actor}');`);
 assert.equal(created.ok,true);const tour=created.tournament_id;receipt.fixture.tour=tour;
 const physical=sql(`SELECT id FROM public.game_tables WHERE club_id='${club}' ORDER BY table_number LIMIT 1;`);
 assert.ok(physical);assert.equal(caller(`SELECT public.floor_open_tournament_table_v3('${tour}','${physical}','manual','${randomUUID()}');`).ok,true);
 const reg=service(`SELECT public.cashier_create_app_registration_v1('${tour}','${player}');`);
 assert.equal(reg.ok,true);assert.equal(reg.total_pay,100000);const registration=reg.registration_id;
 const reference=sql(`SELECT reference_code FROM public.tournament_registrations WHERE id='${registration}';`);
 const account='TEST-'+randomUUID(),providerId='manual-bank-'+randomUUID();
 sql(`INSERT INTO public.platform_bank_accounts(club_id,bank_name,account_number,account_holder,is_active)
 VALUES('${club}','LOCAL TEST BANK','${account}','NO REAL ACCOUNT',true);`);
 const webhook=createSePayWebhookNative(service,{account,providerIds:new Set([providerId])});
 const event={id:providerId,accountNumber:account,transferAmount:100000,transferType:'in',content:reference,
  transactionDate:new Date(Date.now()+7*3600000).toISOString().slice(0,19).replace('T',' ')};
 const send=()=>webhook(new Request('http://local.invalid/functions/v1/sepay-webhook/LOCAL_TEST_ROUTE',{
  method:'POST',headers:{'Content-Type':'application/json',Authorization:'Apikey LOCAL_TEST_WEBHOOK'},body:JSON.stringify(event)}));
 assert.equal((await send()).status,200);
 const bank=sql(`SELECT id FROM public.bank_transactions WHERE provider='sepay' AND account_number='${account}' AND provider_txn_id='${providerId}';`);
 assert.ok(bank);assert.equal(sql(`SELECT api_verified_at IS NULL FROM public.bank_transactions WHERE id='${bank}';`),'t');
 const request=randomUUID();
 const intent=`SELECT public.cashier_sepay_intent_v1('commit','confirm','${bank}','${registration}',NULL,'${request}',
 '{"bank_amount":100000,"total_pay":100000}'::jsonb);`;
 const manual=caller(intent);assert.equal(manual.receipt?.ok,true);assert.equal(manual.receipt?.outcome,'manual_confirmed');
 receipt.manualReceipt=manual;receipt.cases.push('actual manual bank writer before API verification');
 const facts=()=>JSON.parse(sql(`SELECT jsonb_build_object(
 'movements',(SELECT count(*) FROM public.cashier_buyin_movements WHERE registration_id='${registration}'),
 'amount',(SELECT sum(amount) FROM public.cashier_buyin_movements WHERE registration_id='${registration}'),
 'applied',(SELECT sum(applied_amount) FROM public.cashier_buyin_movements WHERE registration_id='${registration}'),
 'settlements',(SELECT count(*) FROM public.payment_settlements WHERE bank_transaction_id='${bank}' AND outcome='manual_confirmed'),
 'entries',(SELECT count(*) FROM public.tournament_entries WHERE registration_id='${registration}'),
 'receipts',(SELECT count(*) FROM public.seat_draw_receipts WHERE registration_id='${registration}' AND status='issued'));`));
 const before=facts();assert.deepEqual(before,{movements:1,amount:100000,applied:100000,settlements:1,entries:1,receipts:1});
 const revenue=()=>JSON.parse(sql(`SELECT floor_private.tour_revenue_live_source_v1('${club}');`));
 receipt.revenueBefore=revenue();
 const verified={provider_txn_id:providerId,account_number:account,amount:100000,transfer_type:'in',content:reference,
  occurred_at:new Date().toISOString(),raw_payload:{fixture:true}};
 const ingest=()=>service(`SELECT to_jsonb(public.sepay_ingest_verified_transactions(${quote(JSON.stringify([verified]))}::jsonb));`);
 assert.equal(ingest(),1);assert.equal(sql(`SELECT status='matched' AND api_verified_at IS NOT NULL FROM public.bank_transactions WHERE id='${bank}';`),'t');
 assert.equal(service(`SELECT public.cashier_record_verified_bank_v1('${bank}',true);`).handled,false);
 assert.deepEqual(facts(),before);receipt.cases.push('independent bank API verification preserves original payment and reconciliation link');
 assert.equal((await send()).status,200);assert.equal(ingest(),0);
 assert.deepEqual(caller(intent).receipt,manual.receipt);
 assert.deepEqual(facts(),before);receipt.revenueAfter=revenue();sameRevenue(receipt.revenueAfter,receipt.revenueBefore);
 receipt.facts=before;receipt.cases.push('duplicate webhook/API and cashier retry preserve one100k one settlement one entry one receipt and original revenue');
 receipt.result='PASS';saved();console.log('MANUAL_BANK100K_API_MATCH_DUPLICATE_NATIVE_PASS');
 }
}catch(error){receipt.result='FAIL';receipt.error=String(error.stack);saved();throw error;}
