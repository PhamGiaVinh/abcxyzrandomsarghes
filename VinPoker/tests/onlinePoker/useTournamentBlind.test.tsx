import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import {useTournamentBlind} from '@/lib/onlinePoker/useTournamentBlind';
import {blindIntentKey,blindPlacementScope,parseBlindPlacement} from '@/lib/onlinePoker/tournamentBlind';
const h=vi.hoisted(()=>({confirm:vi.fn()}));
vi.mock('@/lib/onlinePoker/tournamentBlind',async original=>({...await original<typeof import('@/lib/onlinePoker/tournamentBlind')>(),confirmBlindIntent:(...args:unknown[])=>h.confirm(...args)}));
const actor='11111111-1111-4111-8111-111111111111',table='22222222-2222-4222-8222-222222222222',tour='33333333-3333-4333-8333-333333333333',backend='https://test.example',key=blindIntentKey(actor,backend,table),client={} as Parameters<typeof useTournamentBlind>[0];
const placement=()=>parseBlindPlacement({version:1,actorId:actor,tableId:table,tournamentId:tour,phase:'paused',runtimeEpoch:'2',tableEpoch:'1',roundNo:'2',roundState:'open',status:'placement_required',placementRequired:true,expectedHandNo:'2',handId:null,buttonChoices:[{buttonSeat:3,sbPosition:3,sbSeat:3,bbSeat:4,deadButton:false,deadSb:false}],confirmedPlacement:null},table,actor);
beforeEach(()=>{localStorage.clear();h.confirm.mockReset();Object.defineProperty(document,'hidden',{configurable:true,value:false});Object.defineProperty(navigator,'onLine',{configurable:true,value:true});Object.defineProperty(navigator,'locks',{configurable:true,value:{request:(_key:string,options:unknown,work?:()=>unknown)=>Promise.resolve().then(()=>typeof options==='function'?options():work())}});});afterEach(cleanup);
describe('blind confirmation lifecycle',()=>{
 it.each([false,true])('persists before RPC, keeps confirmation over loading but respects denied=%s',async denied=>{
  const view=placement(),refresh=vi.fn();let done:(value:unknown)=>void;h.confirm.mockImplementation(()=>new Promise(resolve=>{done=resolve;}));
  const hook=renderHook(({v,denied})=>useTournamentBlind(client,v,backend,{actorId:actor,tableId:table,denied},refresh),{initialProps:{v:view as ReturnType<typeof placement>|null,denied:false}});
  act(()=>{void hook.result.current.confirm(3,'Original pending decision',blindPlacementScope(view));});await waitFor(()=>expect(h.confirm).toHaveBeenCalledTimes(1));const raw=localStorage.getItem(key);expect(raw).not.toBeNull();expect(h.confirm.mock.calls[0][1].payload.expectedHandNo).toBe('2');
  hook.rerender({v:null,denied});hook.rerender({v:view,denied});await act(async()=>{done({decisionId:tour,handNo:'2'});});
  if(denied)expect(localStorage.getItem(key)).toBe(raw);else{await waitFor(()=>expect(localStorage.getItem(key)).toBeNull());expect(refresh).toHaveBeenCalled();}expect(h.confirm).toHaveBeenCalledTimes(1);
 });
 it('refuses an old visible choice scope before persisting or applying a new decision',async()=>{
  const old=placement(),current={...placement(),roundNo:'3',expectedHandNo:'3'},refresh=vi.fn(),hook=renderHook(()=>useTournamentBlind(client,current,backend,{actorId:actor,tableId:table,denied:false},refresh));
  await act(async()=>{await hook.result.current.confirm(3,'Original old decision',blindPlacementScope(old));});
  expect(h.confirm).not.toHaveBeenCalled();expect(localStorage.getItem(key)).toBeNull();
 });
});
