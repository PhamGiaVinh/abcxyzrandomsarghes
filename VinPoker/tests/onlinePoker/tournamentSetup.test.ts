import {describe,it,expect,vi} from 'vitest';
import {parseSetupView,captureSetupIntent,setupIntentKey,saveSetupIntent,readSetupIntent,clearSetupIntent,applySetupIntent} from '@/lib/onlinePoker/tournamentSetup';
const actor='11111111-1111-4111-8111-111111111111',club='22222222-2222-4222-8222-222222222222',tour='33333333-3333-4333-8333-333333333333',request='44444444-4444-4444-8444-444444444444',other='55555555-5555-4555-8555-555555555555',backend='https://test.example';
const levels=[{level:1,smallBlind:'100',bigBlind:'200',ante:'200',durationSeconds:1200,isBreak:false}];
const raw=()=>({version:1,actorId:actor,clubId:club,tournamentId:tour,phase:'not_prepared',runtimeEpoch:null,rules:null,levels,levelsReady:true,startingStack:'20000',liveStatus:'registering',tournamentStatus:'registering',sourceClosed:false,confirmedEntryCount:4,physicalTableCount:2,boundTableCount:0,fundingLocked:false,activated:false});
const view=()=>parseSetupView(raw(),actor,club,tour),choices={maxSeats:9,anteMode:'big-blind' as const,shortStackPriority:'blinds_first' as const};
describe('Floor setup contracts and original intent',()=>{
 it('accepts the real awaiting-TD lifecycle while refusing every new setup operation',()=>{
  const frozen=captureSetupIntent(view(),backend,request,'prepare',choices).rules;
  const td=parseSetupView({...raw(),phase:'awaiting_td',runtimeEpoch:'2',rules:frozen,activated:true,sourceClosed:true,fundingLocked:true,boundTableCount:2},actor,club,tour);
  expect(td.phase).toBe('awaiting_td');for(const op of['prepare','open_tables','activate'] as const)expect(()=>captureSetupIntent(td,backend,request,op,choices)).toThrow();
 });
 it('captures server levels plus explicit valid Floor policies, without client financial state',()=>{
  const intent=captureSetupIntent(view(),backend,request,'prepare',choices);
  expect(intent).toMatchObject({actorId:actor,clubId:club,tournamentId:tour,operation:'prepare',requestId:request,rules:{...choices,levels,version:'online-tournament-rules-v1',engineVersion:'ge-1.7',buttonPolicy:'dead-button-v1'}});
  expect(()=>captureSetupIntent(view(),backend,request,'prepare',{...choices,maxSeats:11})).toThrow();
  expect(()=>captureSetupIntent(view(),backend,request,'prepare',{...choices,anteMode:'none'})).toThrow();
  expect(()=>captureSetupIntent(parseSetupView({...raw(),levelsReady:false},actor,club,tour),backend,request,'prepare',choices)).toThrow();
 });
 it('rejects stale identity/club/tournament and inconsistent preparation state; strips unrelated overlays',()=>{
  for(const p of[{actorId:other},{clubId:other},{tournamentId:other},{phase:'prepared',runtimeEpoch:'1'},{activated:true}])expect(()=>parseSetupView({...raw(),...p},actor,club,tour)).toThrow();
  expect(JSON.stringify(parseSetupView({...raw(),secret:'hidden',deck:['Ac']},actor,club,tour))).not.toMatch(/secret|deck/);
 });
 it('offers only the next valid setup operation; never infers a funded activation',()=>{
  expect(()=>captureSetupIntent(view(),backend,request,'activate')).toThrow();
  const prepared={...raw(),phase:'prepared',runtimeEpoch:'1',rules:captureSetupIntent(view(),backend,request,'prepare',choices).rules};
  const p=parseSetupView(prepared,actor,club,tour);expect(captureSetupIntent(p,backend,request,'open_tables').operation).toBe('open_tables');
  expect(()=>captureSetupIntent(p,backend,request,'prepare',choices)).toThrow();
  expect(()=>captureSetupIntent(p,backend,request,'activate')).toThrow();
  expect(captureSetupIntent(parseSetupView({...prepared,boundTableCount:2,fundingLocked:true,sourceClosed:true},actor,club,tour),backend,request,'activate').operation).toBe('activate');
  expect(()=>captureSetupIntent(parseSetupView({...prepared,boundTableCount:2,fundingLocked:true,sourceClosed:true,levels:[{...levels[0],bigBlind:'400'}]},actor,club,tour),backend,request,'activate')).toThrow();
 });
 it('keeps one actor/backend/club/tournament journal, saves before dispatch and refuses replacement or wrong CAS clear',async()=>{
  const intent=captureSetupIntent(view(),backend,request,'prepare',choices),items=new Map<string,string>(),store={getItem:(k:string)=>items.get(k)??null,setItem:(k:string,v:string)=>{items.set(k,v);},removeItem:(k:string)=>{items.delete(k);}},locks={request:vi.fn(async(_k:string,work:()=>unknown)=>work())} as unknown as LockManager;
  const key=setupIntentKey(actor,backend,club,tour);expect(key).toContain(':tournament-setup:');expect(key).not.toBe(setupIntentKey(actor,backend,other,tour));
  await expect(saveSetupIntent(store,undefined,intent)).rejects.toThrow();expect(items.size).toBe(0);
  const saved=await saveSetupIntent(store,locks,intent);expect(readSetupIntent(store,actor,backend,club,tour).intent).toEqual(intent);
  await expect(saveSetupIntent(store,locks,{...intent,requestId:other})).rejects.toThrow();await expect(clearSetupIntent(store,locks,intent,saved+' ')).rejects.toThrow();expect(store.getItem(key)).toBe(saved);
  await clearSetupIntent(store,locks,intent,saved);expect(store.getItem(key)).toBeNull();
 });
 it('sends original key/rules/current expected actor and club; refuses a mismatched or changed-rules receipt',async()=>{
  const intent=captureSetupIntent(view(),backend,request,'prepare',choices);let reply:unknown={version:1,operation:'prepare',status:'prepared',actorId:actor,clubId:club,tournamentId:tour,requestId:request,replayed:true,rules:intent.rules,runtimeEpoch:1,startingStack:'20000',entries:[]};const rpc=vi.fn(()=>({abortSignal:async()=>({data:reply,error:null})})),client={rpc} as unknown as Parameters<typeof applySetupIntent>[0];
  expect(await applySetupIntent(client,intent,new AbortController().signal)).toMatchObject({operation:'prepare',requestId:request});expect(rpc.mock.calls[0]).toEqual(['op_tournament_prepare_v2',{p_tournament_id:tour,p_rules:intent.rules,p_request_id:request,p_expected_actor_id:actor,p_expected_club_id:club}]);
  for(const p of[{actorId:other},{clubId:other},{requestId:other},{rules:{...intent.rules,maxSeats:8}}]){const saved=reply;reply={...reply as object,...p};await expect(applySetupIntent(client,intent,new AbortController().signal)).rejects.toThrow();reply=saved;}
 });
 it('accepts only an exact durable terminal rejection so revised setup can proceed without executing a late original request',async()=>{
  const intent=captureSetupIntent(view(),backend,request,'prepare',choices);let reply:unknown={version:1,operation:'prepare',status:'rejected',actorId:actor,clubId:club,tournamentId:tour,requestId:request,replayed:true,rules:intent.rules,reason:'tournament_setup_levels_changed'};
  const client={rpc:()=>({abortSignal:async()=>({data:reply,error:null})})} as unknown as Parameters<typeof applySetupIntent>[0];
  expect(await applySetupIntent(client,intent,new AbortController().signal)).toMatchObject({status:'rejected',reason:'tournament_setup_levels_changed'});
  reply={...reply as object,rules:{...intent.rules,maxSeats:8}};await expect(applySetupIntent(client,intent,new AbortController().signal)).rejects.toThrow();
 });
});
