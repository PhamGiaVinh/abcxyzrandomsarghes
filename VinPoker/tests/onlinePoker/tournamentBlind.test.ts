import {describe,it,expect,vi} from 'vitest';
import {parseBlindPlacement,captureBlindIntent,confirmBlindIntent,blindIntentKey,saveBlindIntent,readBlindIntent,clearBlindIntent} from '@/lib/onlinePoker/tournamentBlind';
const actor='11111111-1111-4111-8111-111111111111',table='22222222-2222-4222-8222-222222222222',tour='33333333-3333-4333-8333-333333333333',request='44444444-4444-4444-8444-444444444444',other='55555555-5555-4555-8555-555555555555',backend='https://test.example';
const positions={buttonSeat:3,sbPosition:3,sbSeat:3,bbSeat:4,deadButton:false,deadSb:false};
const view=()=>({version:1,actorId:actor,tableId:table,tournamentId:tour,phase:'paused',runtimeEpoch:'2',tableEpoch:'1',roundNo:'2',roundState:'open',status:'placement_required',placementRequired:true,expectedHandNo:'2',handId:null,buttonChoices:[positions],confirmedPlacement:null});
describe('TD blind decision boundary',()=>{
 it('reads the valid awaiting-TD phase without permitting a new blind decision',()=>{
  const waiting=parseBlindPlacement({...view(),phase:'awaiting_td',roundState:'awaiting_td',status:'waiting_for_round',placementRequired:false,buttonChoices:[],confirmedPlacement:null},table,actor);
  expect(waiting.phase).toBe('awaiting_td');expect(()=>captureBlindIntent(waiting,backend,request,3,'TD still reviewing results')).toThrow();
 });
 it('only captures a server-offered button with original scope and a trimmed reason',()=>{
  const v=parseBlindPlacement(view(),table,actor),intent=captureBlindIntent(v,backend,request,3,'  Floor confirms original pending hand  ');
  expect(intent.payload).toEqual({runtimeEpoch:'2',tableEpoch:'1',roundNo:'2',expectedHandNo:'2',buttonSeat:3,reason:'Floor confirms original pending hand'});
  expect(()=>captureBlindIntent(v,backend,request,7,'Valid reason')).toThrow();
  expect(()=>captureBlindIntent(v,backend,request,3,'  x ')).toThrow();
 });
 it('refuses another actor/table and strips cards or engine overlays before UI use',()=>{
  for(const patch of [{actorId:other},{tableId:other}])expect(()=>parseBlindPlacement({...view(),...patch},table,actor)).toThrow();
  const parsed=parseBlindPlacement({...view(),deck:['Ac'],state:{private:true},buttonChoices:[{...positions,cards:['Ad']}]},table,actor);
  expect(JSON.stringify(parsed)).not.toMatch(/cards|deck|private/);
  expect(()=>parseBlindPlacement({...view(),buttonChoices:[positions,positions]},table,actor)).toThrow();
 });
 it('uses a separate durable journal and refuses to replace or clear a different pending request',async()=>{
  const intent=captureBlindIntent(parseBlindPlacement(view(),table,actor),backend,request,3,'Original TD decision'),items=new Map<string,string>(),storage={getItem:(k:string)=>items.get(k)??null,setItem:(k:string,v:string)=>{items.set(k,v);},removeItem:(k:string)=>{items.delete(k);}},locks={request:vi.fn(async(_key:string,work:()=>unknown)=>work())} as unknown as LockManager;
  expect(blindIntentKey(actor,backend,table)).toContain(':tournament-blind:');
  const raw=await saveBlindIntent(storage,locks,intent);
  expect(readBlindIntent(storage,actor,backend,table).intent).toEqual(intent);
  await expect(saveBlindIntent(storage,locks,{...intent,requestId:other})).rejects.toThrow();
  await expect(clearBlindIntent(storage,locks,intent,raw+' ')).rejects.toThrow();
  expect(storage.getItem(blindIntentKey(actor,backend,table))).toBe(raw);
  await clearBlindIntent(storage,locks,intent,raw);expect(readBlindIntent(storage,actor,backend,table).intent).toBeNull();
 });
 it('sends the original decision with expected actor and accepts only the exact matching proof',async()=>{
  const intent=captureBlindIntent(parseBlindPlacement(view(),table,actor),backend,request,3,'Original TD decision'),decision={...positions,decisionId:other,handNo:'2',runtimeEpoch:'2',tableEpoch:'1',roundNo:'2',reason:intent.payload.reason,confirmedBy:actor,confirmedAt:'2026-12-03T00:00:00Z'};
  let reply:unknown={version:1,status:'confirmed',actorId:actor,tableId:table,tournamentId:tour,requestId:request,decision,alreadyConfirmed:false,replayed:false};
  const rpc=vi.fn(()=>({abortSignal:async()=>({data:reply,error:null})})),client={rpc} as unknown as Parameters<typeof confirmBlindIntent>[0];
  expect(await confirmBlindIntent(client,intent,new AbortController().signal)).toMatchObject({decisionId:other,handNo:'2'});
  expect(rpc.mock.calls[0]).toEqual(['op_tournament_confirm_blind_placement_v2',{p_table_id:table,p_runtime_epoch:'2',p_table_epoch:'1',p_round_no:'2',p_expected_hand_no:'2',p_button_seat:3,p_reason:'Original TD decision',p_request_id:request,p_expected_actor_id:actor}]);
  reply={...reply as object,actorId:other};await expect(confirmBlindIntent(client,intent,new AbortController().signal)).rejects.toThrow();
  reply={version:1,status:'confirmed',actorId:actor,tableId:table,tournamentId:tour,requestId:request,decision:{...decision,handNo:'3'},alreadyConfirmed:false,replayed:true};await expect(confirmBlindIntent(client,intent,new AbortController().signal)).rejects.toThrow();
 });
});
