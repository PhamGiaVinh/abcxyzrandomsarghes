import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {z} from 'zod';
import {expect,it} from 'vitest';
import {canReadBuyinReceipt,isRetiredSeatForLiveBuyin} from '../../supabase/functions/get-buyin-receipt/access';

const tour='33333333-3333-4333-8333-333333333333',club='44444444-4444-4444-8444-444444444444';
const actor='11111111-1111-4111-8111-111111111111',reg='22222222-2222-4222-8222-222222222222';
async function run(total:unknown,stack:unknown,seatReceipt:unknown=null,expectedStatus=200,authFailure:unknown=null,payment?:unknown,caller=actor,rpcs:string[]=[],role?:'owner'|'cashier'){
 let handler!:(req:Request)=>Promise<Response>;
 const rows:Record<string,unknown>={
  tournament_registrations:{id:reg,tournament_id:tour,club_id:club,player_id:actor,total_pay:total,status:'pending'},
  tournaments:{id:tour,club_id:club,name:'TEST',starting_stack:stack},seat_draw_receipts:seatReceipt,
  clubs:{name:'TEST'},club_members:null,profiles:null,cashier_refund_requests:null,cashier_buyin_movements:[{applied_amount:50}],
 };
 let adminReads=0;
 const knownTotal=(typeof total==='number'||typeof total==='string'&&total.trim()!=='' )&&Number.isFinite(Number(total))?Number(total):null;
 const defaultPayment={ok:true,source:'cashier_registration_payment_v2',registration_id:reg,club_id:club,tournament_id:tour,player_id:actor,
  total_pay:knownTotal,received_amount:50,remaining_amount:knownTotal===null?null:Math.max(knownTotal-50,0),refund_status:null,refunded_at:null};
 const admin={rpc:async(name:string,args:Record<string,string>)=>{
  rpcs.push(name);
  if(name==='is_club_owner'||name==='is_club_cashier'){
   expect(args).toEqual({_user_id:caller,_club_id:club});
   return {data:name==='is_club_'+role,error:null};
  }
  if(name!=='cashier_registration_payment_summary_v2'||args.p_registration_id!==reg)throw Error('Unexpected payment lookup');
  return {data:payment===undefined?defaultPayment:payment,error:null};
 },from:(table:string)=>{
  adminReads++;
  const q:Record<string,unknown>={};
  for(const method of ['select','eq','is','order','limit'])q[method]=()=>q;
  q.in=(key:string,values:string[])=>{expect(key).toBe("status");expect(values).toEqual(["issued","printed"]);return q;};
  q.maybeSingle=()=>Promise.resolve({data:rows[table],error:null});
  q.then=(resolve:(v:unknown)=>unknown)=>Promise.resolve({data:rows[table],error:null}).then(resolve);
  return q;
 }};
 const source=readFileSync('supabase/functions/get-buyin-receipt/index.ts','utf8').replace(/import\s+[\s\S]*?from\s+"[^"]+";/g,'');
 runInNewContext(ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{
  createClient:(_url:string,key:string)=>key==='ANON'?{auth:{getUser:async()=>{
    if(authFailure instanceof Error)throw authFailure;
    return {data:{user:{id:caller}},error:authFailure};
  }}}:admin,
  z,canReadBuyinReceipt,isRetiredSeatForLiveBuyin,retryFetch:()=>{throw Error('external fetch forbidden');},
  handleOptions:()=>null,corsHeaders:()=>({}),jsonResp:(_req:Request,body:unknown,status=200)=>new Response(JSON.stringify(body),{status}),
  parseBody:async(req:Request,schema:z.ZodTypeAny)=>{const result=schema.safeParse(await req.json());return result.success?{ok:true,data:result.data}:{ok:false,response:new Response('',{status:400})};},
  Deno:{env:{get:(key:string)=>({SUPABASE_URL:'http://local.invalid',SUPABASE_ANON_KEY:'ANON',SUPABASE_SERVICE_ROLE_KEY:'SERVICE'}[key])},serve:(fn:typeof handler)=>{handler=fn;}},console,
 });
 const response=await handler(new Request('http://local.invalid/receipt',{method:'POST',headers:{Authorization:'Bearer LOCAL_TEST'},body:JSON.stringify({registration_id:reg})}));
 expect(response.status).toBe(expectedStatus);if(authFailure)expect(adminReads).toBe(0);return await response.json();
}
it('uses canonical allocated payment rather than missing direct buyin movements',async()=>{
 const {receipt}=await run(510000,20000,null,200,null,{ok:true,source:'cashier_registration_payment_v2',registration_id:reg,
  club_id:club,tournament_id:tour,player_id:actor,total_pay:510000,received_amount:510000,remaining_amount:0,refund_status:null,refunded_at:null});
 expect(receipt.received_amount).toBe(510000);expect(receipt.remaining_amount).toBe(0);expect(receipt.payment_state).toBe('paid_waiting_seat');
});
it.each(['club','registration','remaining','missing'])('fails closed for an unverified payment summary (%s)',async kind=>{
 const payment={ok:true,source:'cashier_registration_payment_v2',registration_id:reg,club_id:club,tournament_id:tour,player_id:actor,
  total_pay:510000,received_amount:510000,remaining_amount:0,refund_status:null,refunded_at:null};
 if(kind==='club')payment.club_id=tour;if(kind==='registration')payment.registration_id=actor;if(kind==='remaining')payment.remaining_amount=1;
 const response=await run(510000,20000,null,500,null,kind==='missing'?null:payment);expect(response).toEqual({error:'RECEIPT_LOOKUP_FAILED'});
});
it('retains refunded status and original applied amount from the same server snapshot',async()=>{
 const {receipt}=await run(510000,20000,null,200,null,{ok:true,source:'cashier_registration_payment_v2',registration_id:reg,
  club_id:club,tournament_id:tour,player_id:actor,total_pay:510000,received_amount:510000,remaining_amount:0,refund_status:'paid',refunded_at:'2026-12-07T00:00:00Z'});
 expect(receipt.payment_state).toBe('refunded');expect(receipt.status).toBe('refunded');expect(receipt.received_amount).toBe(510000);
});
it.each([null,'',false])('does not turn missing receipt numbers into zero or infer fully paid (%j)',async value=>{
 const {receipt}=await run(value,value);
 expect(receipt.total_pay).toBeNull();expect(receipt.starting_stack).toBeNull();
 expect(receipt.received_amount).toBe(50);expect(receipt.remaining_amount).toBeNull();expect(receipt.payment_state).toBe('unverified');
});
it('retains valid numeric strings and computes the existing partial payment state',async()=>{
 const {receipt}=await run('100','30000');
 expect(receipt.total_pay).toBe(100);expect(receipt.starting_stack).toBe(30000);
 expect(receipt.remaining_amount).toBe(50);expect(receipt.payment_state).toBe('partial');
});
it('preserves an explicit numeric zero rather than treating it as missing',async()=>{
 const {receipt}=await run(0,0);expect(receipt.total_pay).toBe(0);expect(receipt.starting_stack).toBe(0);
});
it('preserves the canonical QR when the secondary receipt matches registration, tournament and player',async()=>{
 const {receipt}=await run(100,30000,{registration_id:reg,tournament_id:tour,player_id:actor,receipt_code:'LOCAL-QR',display_name:'LOCAL TEST',status:'issued',table_number:7,seat_number:3});
 expect(receipt.qr_value).toBe('LOCAL-QR');expect(receipt.table_number).toBe(7);expect(receipt.seat_number).toBe(3);
});
it.each(['player_id','tournament_id','registration_id'])('does not expose a secondary seat receipt with a mismatched %s',async(field)=>{
 const packet={registration_id:reg,tournament_id:tour,player_id:actor,receipt_code:'PRIVATE-OTHER-QR',display_name:'PRIVATE OTHER',status:'issued',[field]:'other'};
 const response=await run(100,30000,packet,404);expect(JSON.stringify(response)).not.toContain('PRIVATE');
});
it.each([{status:503},{status:429},{message:'unavailable'},new TypeError('offline')])('does not label Auth outages as invalid login (%j)',async error=>{
 const response=await run(100,30000,null,503,error);expect(response.error).toBe('AUTHENTICATION_UNAVAILABLE');
});
it.each([400,401,403,422])('retains invalid-credential denial for Auth status %s',async status=>{
 const response=await run(100,30000,null,401,{status});expect(response.error).toBe('UNAUTHORIZED');
});

const funding = { intent_id:'55555555-5555-4555-8555-555555555555', received:560000,applied:510000,
 unallocated:50000,returned_unallocated_amount:0,refunded_amount:0,net_received:560000,net_applied:510000 };
it('exposes gross deposits, applied buy-in and surplus as separate server facts',async()=>{
 const payment={ok:true,source:'cashier_registration_payment_v2',registration_id:reg,club_id:club,tournament_id:tour,player_id:actor,
 total_pay:510000,received_amount:510000,remaining_amount:0,refund_status:null,refunded_at:null,funding};
 const {receipt}=await run(510000,20000,null,200,null,payment);
 expect(receipt.funding).toEqual(funding);expect(receipt.total_pay).toBe(510000);expect(receipt.received_amount).toBe(510000);
});
it.each([{...funding,unallocated:0},{...funding,applied:560000,unallocated:0}, {...funding,received:Number.MAX_SAFE_INTEGER+1}])('rejects a funding snapshot with invalid conservation or applied payment (%j)',async funding=>{
 const payment={ok:true,source:'cashier_registration_payment_v2',registration_id:reg,club_id:club,tournament_id:tour,player_id:actor,
 total_pay:510000,received_amount:510000,remaining_amount:0,refund_status:null,refunded_at:null,funding};
 const result=await run(510000,20000,null,500,null,payment);expect(result.error).toBe('RECEIPT_LOOKUP_FAILED');
});

it('keeps a superseded seat QR out of a live registration with a V04 summary',async()=>{
 const body=await run(100,30000,{registration_id:reg,tournament_id:tour,player_id:actor,receipt_code:'RETIRED',status:'superseded'},404);
 expect(body).toEqual({error:'RECEIPT_NOT_FOUND'});
});

const scopedSummary = {
 ok:true,source:'cashier_registration_payment_v2',registration_id:reg,club_id:club,tournament_id:tour,player_id:actor,
 total_pay:560000,received_amount:560000,remaining_amount:0,refund_status:null,refunded_at:null,
};
it.each(['tournament_id','player_id'])('V04 scoped summary rejects a mismatched %s',async field=>{
 const response=await run(560000,20000,null,500,null,{...scopedSummary,[field]:'99999999-9999-4999-8999-999999999999'});
 expect(response.error).toBe('RECEIPT_LOOKUP_FAILED');
 expect(response).not.toHaveProperty('receipt');
});
it.each([{...scopedSummary,total_pay:550000},{...scopedSummary,source:'wrong_source'}])(
 'V04 scoped summary never falls back to direct movements on a wrong total or source (%j)',async summary=>{
 const response=await run(560000,20000,null,500,null,summary);
 expect(response.error).toBe('RECEIPT_LOOKUP_FAILED');
 expect(response).not.toHaveProperty('receipt');
});

it('V04 scoped summary is never requested for an unrelated caller',async()=>{
 const rpcs:string[]=[];
 const response=await run(560000,20000,null,404,null,scopedSummary,'99999999-9999-4999-8999-999999999999',rpcs);
 expect(response).toEqual({error:'RECEIPT_NOT_FOUND'});
 expect(rpcs).toEqual(['is_club_owner','is_club_cashier']);
});

it.each(['owner','cashier'] as const)('V04 scoped summary checks the registration club before a %s reads the current seat',async role=>{
 const rpcs:string[]=[];
 const seat={registration_id:reg,tournament_id:tour,player_id:actor,receipt_code:'ACTIVE',status:'issued',table_number:7,seat_number:3};
 const {receipt}=await run(560000,20000,seat,200,null,scopedSummary,'99999999-9999-4999-8999-999999999999',rpcs,role);
 const checks=role==='owner'?['is_club_owner']:['is_club_owner','is_club_cashier'];
 expect(rpcs).toEqual([...checks,'cashier_registration_payment_summary_v2']);
 expect(receipt).toMatchObject({registration_id:reg,received_amount:560000,receipt_code:'ACTIVE',qr_value:'ACTIVE'});
});
