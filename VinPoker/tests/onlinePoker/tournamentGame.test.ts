import {describe,it,expect,vi} from 'vitest';
import {captureTournamentAction,captureTournamentStart,parseTournamentLegal,submitTournamentIntent,resolveTournamentAction,resolveTournamentStart} from '@/lib/onlinePoker/tournamentGame';
import type {TournamentFrame} from '@/lib/onlinePoker/tournamentFrame';
const h=vi.hoisted(()=>({frame:vi.fn()}));
vi.mock('@/lib/onlinePoker/tournamentFrame',()=>({readTournamentFrame:(...args:unknown[])=>h.frame(...args)}));
const actor='11111111-1111-4111-8111-111111111111',table='22222222-2222-4222-8222-222222222222',hand='33333333-3333-4333-8333-333333333333',entry='44444444-4444-4444-8444-444444444444',key='55555555-5555-4555-8555-555555555555',page='66666666-6666-4666-8666-666666666666',backend='https://test.example';
const frame=()=>({context:{actorId:actor,tableId:table,mode:'tournament',table:{id:table},tournament:{operator:false,phase:'running',runtimeEpoch:'1',tableEpoch:'2',roundNo:'4',handId:hand,entry:{entryId:entry,entryEpoch:'3',seat:3,status:'seated'},lease:{leaseEpoch:'5',current:true,actorId:actor,sessionId:page,expiresAt:new Date(Date.now()+30000).toISOString()}}},seats:[{seat_no:3,user_id:actor,stack:'20000',status:'sitting',entryStatus:'seated',displayName:null},{seat_no:4,user_id:entry,stack:'20000',status:'sitting',entryStatus:'seated',displayName:null}],hand:{handId:hand,handNo:'5',stateVersion:9,wire:{status:'betting',toAct:3,seats:[{seat:3,playerId:actor}]}},handCurrent:true}) as TournamentFrame;
const signal=()=>new AbortController().signal;
type Invoker=(name:string,options:{body:Record<string,unknown>})=>Promise<{data:unknown;error:null}>;
const client=(invoke:ReturnType<typeof vi.fn>)=>({functions:{invoke}}) as unknown as Parameters<typeof submitTournamentIntent>[0];
describe('controlled game boundary',()=>{
 it('refuses new Starts with one canonical player or an inactive lifecycle; old waiting keys do not dispatch while TD reviews',async()=>{
  const ready=frame();ready.context.tournament.operator=true;const original=captureTournamentStart(ready,actor,backend,key);
  for(const phase of['prepared','awaiting_td','complete']){const f=frame();f.context.tournament.operator=true;f.context.tournament.phase=phase;expect(()=>captureTournamentStart(f,actor,backend,key)).toThrow();}
  const single=frame();single.context.tournament.operator=true;single.seats=single.seats.slice(0,1);expect(()=>captureTournamentStart(single,actor,backend,key)).toThrow();
  const td=frame();td.context.tournament.operator=true;td.context.tournament.phase='awaiting_td';const invoke=vi.fn<Invoker>();expect(await submitTournamentIntent(client(invoke),original,td,page,signal())).toEqual({kind:'waiting',code:'result_required'});expect(invoke).not.toHaveBeenCalled();
 });
 it('freezes the next hand at click time and sends it unchanged after the frame advances',async()=>{
  const f=frame();f.context.tournament.operator=true;f.hand.wire.status='complete';
  const intent=captureTournamentStart(f,actor,backend,key);
  expect(intent.payload).toMatchObject({expectedHandNo:'6'});
  f.hand.handNo='7';
  const invoke=vi.fn<Invoker>(async()=>({data:{status:'replayed',tableId:table,handId:hand,handNo:'6',roundNo:'5'},error:null}));
  expect(await submitTournamentIntent(client(invoke),intent,f,page,signal())).toMatchObject({kind:'confirmed',handNo:'6'});
  expect(invoke.mock.calls[0][1].body).toHaveProperty('expectedHandNo','6');
 });
 it('refuses a legal menu from another hand/version/seat and strips private overlays',()=>{
  const f=frame(),menu={ok:true,handId:hand,stateVersion:9,mySeat:3,legal:{seat:3,types:['fold','call'],toCall:'100',canCheck:false,minRaiseTo:'200',maxRaiseTo:'1000'},view:{myHoleCards:['Ac','Ad']}};
  expect(parseTournamentLegal(menu,f)).toEqual(menu.legal);
  for(const patch of [{handId:entry},{stateVersion:10},{mySeat:4}])expect(()=>parseTournamentLegal({...menu,...patch},f)).toThrow();
 });
 it('never resends an older journal without a captured target or accepts another hand as confirmation',async()=>{
  const f=frame();f.context.tournament.operator=true;const intent=captureTournamentStart(f,actor,backend,key);
  const invoke=vi.fn<Invoker>(async()=>({data:{status:'replayed',tableId:table,handId:hand,handNo:'6',roundNo:'4'},error:null}));
  await expect(submitTournamentIntent(client(invoke),intent,f,page,signal())).rejects.toThrow('TOURNAMENT_START_RECEIPT_CHANGED');
  delete intent.payload.expectedHandNo;
  expect(await submitTournamentIntent(client(invoke),intent,f,page,signal())).toEqual({kind:'waiting',code:'start_target_required'});
  expect(invoke).toHaveBeenCalledTimes(1);
 });
 it('sends the persisted original action and key, without leaking journal metadata or trusting returned private views',async()=>{
  const f=frame(),intent=captureTournamentAction(f,actor,backend,key,{type:'call'}),invoke=vi.fn<Invoker>(async()=>({data:{ok:true,handId:hand,stateVersion:10,view:{myHoleCards:['Ac','Ad']}},error:null}));
  expect(await submitTournamentIntent(client(invoke),intent,f,page,signal())).toEqual({kind:'confirmed',handId:hand,stateVersion:10});
  expect(invoke.mock.calls[0][1].body).toMatchObject({op:'tournament_submit_action',idempotencyKey:key,expectedStateVersion:9,expectedActorId:actor,tournament:{entryId:entry,leaseEpoch:'5'}});
  expect(invoke.mock.calls[0][1].body).not.toHaveProperty('handNo');
 });
 it('keeps the logical Start key while using freshly explicitly owned authority, and refuses an expired controller',async()=>{
  const f=frame();f.context.tournament.operator=true;const intent=captureTournamentStart(f,actor,backend,key);f.context.tournament.lease.leaseEpoch='6';
  const invoke=vi.fn<Invoker>(async()=>({data:{status:'replayed',tableId:table,handId:hand,handNo:'5',roundNo:'4'},error:null}));
  expect(await submitTournamentIntent(client(invoke),intent,f,page,signal())).toMatchObject({kind:'confirmed',handId:hand});
  expect(invoke.mock.calls[0][1].body).toMatchObject({requestId:key,sessionId:page,leaseEpoch:'6',runtimeEpoch:'1',tableEpoch:'2'});
  f.context.tournament.lease.current=false;expect(await submitTournamentIntent(client(invoke),intent,f,page,signal())).toEqual({kind:'waiting',code:'runner_required'});expect(invoke).toHaveBeenCalledTimes(1);
 });
 it('proves a stale action absent only by a fresh past frame followed by missing original receipt',async()=>{
  const original=frame(),intent=captureTournamentAction(original,actor,backend,key,{type:'fold'}),past=frame();past.hand.stateVersion=10;
  const order:string[]=[];h.frame.mockImplementation(async()=>{order.push('frame');return past;});
  const invoke=vi.fn<Invoker>(async()=>{order.push('receipt');return{data:{ok:false,code:'receipt_not_found'},error:null};});
  expect(await resolveTournamentAction(client(invoke),intent,signal())).toEqual({kind:'not_applied'});expect(order).toEqual(['frame','receipt']);expect(invoke.mock.calls[0][1].body.op).toBe('get_tournament_action_receipt');
  h.frame.mockResolvedValue(original);expect(await resolveTournamentAction(client(invoke),intent,signal())).toEqual({kind:'missing'});
 });
 it('does not infer absence from a current-role denial or clear a mismatched success',async()=>{
  const f=frame(),intent=captureTournamentAction(f,actor,backend,key,{type:'fold'});h.frame.mockResolvedValue(f);
  const denied=vi.fn<Invoker>(async()=>({data:{ok:false,code:'not_allowed'},error:null}));expect(await resolveTournamentAction(client(denied),intent,signal())).toEqual({kind:'rejected',code:'not_allowed'});
  const wrong=vi.fn<Invoker>(async()=>({data:{ok:true,handId:entry,stateVersion:10},error:null}));await expect(submitTournamentIntent(client(wrong),intent,f,page,signal())).rejects.toThrow();
 });
 it('reads original Start proof without a live controller and accepts terminal absence only from the completed-runtime contract',async()=>{
  const f=frame();f.context.tournament.operator=true;const intent=captureTournamentStart(f,actor,backend,key);f.context.tournament.lease.current=false;
  let reply:unknown={version:1,actorId:actor,tableId:table,requestId:key,runtimeEpoch:'1',tableEpoch:'2',status:'found',receipt:{status:'started',handId:hand,handNo:'5',roundNo:'4'}};
  const rpc=vi.fn((name:string)=>{expect(name).toBe('op_tournament_get_start_receipt_v1');return {abortSignal:async()=>({data:reply,error:null})};}),c={rpc} as unknown as Parameters<typeof resolveTournamentStart>[0];
  expect(await resolveTournamentStart(c,intent,signal())).toEqual({kind:'confirmed',handId:hand,handNo:'5',roundNo:'4'});
  expect(rpc.mock.calls[0][0]).toBe('op_tournament_get_start_receipt_v1');
  reply={version:1,actorId:actor,tableId:table,requestId:key,runtimeEpoch:'1',tableEpoch:'2',status:'not_applied',reason:'runtime_complete'};
  expect(await resolveTournamentStart(c,intent,signal())).toEqual({kind:'not_applied'});
  reply={...reply as object,requestId:entry};await expect(resolveTournamentStart(c,intent,signal())).rejects.toThrow();
 });
});
