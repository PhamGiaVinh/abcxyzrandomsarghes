import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {runRegisterBrowserEdge} from './registerBrowserEdge.local.mjs';
const tour='11111111-1111-4111-8111-111111111111',club='22222222-2222-4222-8222-222222222222';
const bank='33333333-3333-4333-8333-333333333333';
beforeEach(()=>vi.stubEnv('VINPOKER_NATIVE_BROWSER','1'));
afterEach(()=>vi.unstubAllEnvs());
it.each(['exclusive','cross-club-duplicate','foreign-only'])('models global SePay account exclusivity (%s)',async(mode)=>{
 const queries:string[]=[];
 const sql=(query:string)=>{
  queries.push(query);
  if(query==='SELECT current_database();')return 'vinpoker_ops_cash115_qualified_c';
  if(query.includes("extname='pg_net'"))return 'f';
  if(query.includes('FROM public.tournaments'))return JSON.stringify([{id:tour,club_id:club,name:'TEST',buy_in:100000,rake_amount:0}]);
  if(query.includes('FROM public.cashier_tour_settings'))return JSON.stringify([{enabled:true}]);
  if(query.includes('FROM public.club_payment_config'))return JSON.stringify([{master_account_number:'LOCAL_TEST_ACCOUNT'}]);
  if(query.includes('FROM public.platform_bank_accounts')){
   if(query.includes('SELECT bank_bin'))return JSON.stringify([{bank_bin:'LOCAL_TEST_BIN'}]);
   const own={id:bank,club_id:club,bank_name:'LOCAL_TEST',account_number:'LOCAL_TEST_ACCOUNT',account_holder:'TEST',qr_code_url:null};
   return JSON.stringify(mode==='exclusive'?[own]:mode==='foreign-only'?[{...own,club_id:'44444444-4444-4444-8444-444444444444'}]
    :[own,{...own,id:'55555555-5555-4555-8555-555555555555',club_id:'44444444-4444-4444-8444-444444444444'}]);
  }
  if(query.includes('cashier_route_app_registration_v2'))return JSON.stringify({ok:true,already_registered:true,registration_id:'existing-test',status:'pending',reference_code:'FROZEN_TEST',total_pay:100000,buy_in:100000,platform_fixed_fee:0,price_snapshot:{rake:0,service_fee:0}});
  throw new Error('Unexpected TEST SQL shape');
 };
 const result=await runRegisterBrowserEdge({body:{tournament_id:tour},fixture:{tour,club},user:{id:'local-test-player'},sql,log:[]});
 expect(result.status).toBe(mode==='exclusive'?200:500);
 const body=await result.json();
 if(mode==='exclusive')expect(body).toMatchObject({success:true,already_registered:true,registration_id:'existing-test',total_pay:100000});
 else expect(body.error).toBe('SePay master account is not exclusive to this club');
 const accountQuery=queries.find(query=>query.includes('FROM public.platform_bank_accounts')&&query.includes('account_number='));
 expect(accountQuery).toBeDefined();
 expect(accountQuery).not.toContain(`club_id='${club}'`);
 expect(queries.filter(query=>query.includes('cashier_route_app_registration_v2'))).toHaveLength(mode==='exclusive'?1:0);
});

const player='44444444-4444-4444-8444-444444444444',request='55555555-5555-4555-8555-555555555555';
const intent={ok:true,workflow:'v04_funding_v2',intent_id:'66666666-6666-4666-8666-666666666666',club_id:club,tournament_id:tour,player_id:player,
 reference_code:'VINQ123456789ABC',quote_hash:'a'.repeat(32),status:'open',expires_at:'2026-12-08T12:00:00Z',accepted:false,
 quote:{version:'v04-quote-v1',buy_in:500000,rake:50000,service_fee:10000,platform_fee:0,maximum_total:560000,discounted_total:510000},
 received:0,applied:0,unallocated:0,returned_unallocated_amount:0,net_received:0,registration_id:null,registration_status:null,
 free_rake_awarded:false,refund_status:null,refunded_amount:0,net_applied:0,admission_state:'not_committed'};
function prospectiveSql(query:string){
 if(query==='SELECT current_database();')return 'vinpoker_ops_cash115_qualified_c';
 if(query.includes("extname='pg_net'"))return 'f';
 if(query.includes('FROM public.tournaments'))return JSON.stringify([{id:tour,club_id:club,name:'TEST',buy_in:500000,rake_amount:50000}]);
 if(query.includes('FROM public.cashier_tour_settings'))return JSON.stringify([{enabled:true}]);
 if(query.includes('FROM public.club_payment_config'))return '[]';
 if(query.includes('cashier_route_app_registration_v2'))return JSON.stringify({ok:false,error:'intent_workflow_required'});
 throw Error('Unexpected prospective test query');
}
it('returns a distinct intent envelope through the verified caller client',async()=>{
 const caller=vi.fn(async()=>({data:intent,error:null}));
 const r=await runRegisterBrowserEdge({body:{tournament_id:tour,registration_protocol:'v04',request_id:request},fixture:{tour,club},user:{id:player},sql:prospectiveSql,log:[],userRpc:caller});
 expect(r.status).toBe(200);expect(caller).toHaveBeenCalledWith('cashier_create_buyin_intent_v2',{p_tournament_id:tour,p_request_id:request});
 const body=await r.json();expect(body).toMatchObject({success:true,kind:'buyin_intent',protocol:'v04',intent:{intent_id:intent.intent_id,accepted:false}});
 expect(body).not.toHaveProperty('registration_id');expect(body).not.toHaveProperty('total_pay');
});
it('requires an upgraded caller rather than allocating an intent for an old client',async()=>{
 const caller=vi.fn();const r=await runRegisterBrowserEdge({body:{tournament_id:tour},fixture:{tour,club},user:{id:player},sql:prospectiveSql,log:[],userRpc:caller});
 expect(r.status).toBe(409);expect((await r.json()).code).toBe('INTENT_PROTOCOL_REQUIRED');expect(caller).not.toHaveBeenCalled();
});

it.each(['wrong player','wrong club','invalid amount','false conservation'])('rejects %s in prospective receipt',async kind=>{
 const data={...intent,quote:{...intent.quote}};
 if(kind==='wrong player')data.player_id='77777777-7777-4777-8777-777777777777';
 if(kind==='wrong club')data.club_id='77777777-7777-4777-8777-777777777777';
 if(kind==='invalid amount')data.quote.maximum_total=-1;
 if(kind==='false conservation')data.unallocated=1;
 const r=await runRegisterBrowserEdge({body:{tournament_id:tour,registration_protocol:'v04',request_id:request},fixture:{tour,club},user:{id:player},sql:prospectiveSql,log:[],userRpc:async()=>({data,error:null})});
 expect(r.status).toBe(500);expect(await r.json()).not.toHaveProperty('intent');
});
it('rejects a prospective client without a stable request identity before database work',async()=>{
 const caller=vi.fn();const r=await runRegisterBrowserEdge({body:{tournament_id:tour,registration_protocol:'v04'},fixture:{tour,club},user:{id:player},sql:q=>{if(q==='SELECT current_database();')return 'vinpoker_ops_cash115_qualified_c';if(q.includes('pg_net'))return 'f';throw Error('No product DB read expected');},log:[],userRpc:caller});
 expect(r.status).toBe(400);expect(caller).not.toHaveBeenCalled();
});

it('keeps an active funding intent fenced when the legacy cashier setting is off',async()=>{
 const sql=(query:string)=>{
  if(query.includes('FROM public.cashier_tour_settings'))return JSON.stringify([{enabled:false}]);
  if(query.includes('FROM public.platform_bank_accounts'))return JSON.stringify([{id:bank,bank_name:'LEGACY',account_number:'LEGACY_ACCOUNT',account_holder:'TEST',qr_code_url:null}]);
  return prospectiveSql(query);
 };
 const r=await runRegisterBrowserEdge({body:{tournament_id:tour},fixture:{tour,club},user:{id:player},sql,log:[]});
 expect(r.status).toBe(409);expect((await r.json()).code).toBe('INTENT_PROTOCOL_REQUIRED');
});
