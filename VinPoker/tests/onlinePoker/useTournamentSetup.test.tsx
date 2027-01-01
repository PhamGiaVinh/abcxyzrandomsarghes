import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import {useTournamentSetup} from '@/lib/onlinePoker/useTournamentSetup';
import {parseSetupView,setupIntentKey} from '@/lib/onlinePoker/tournamentSetup';
const h=vi.hoisted(()=>({apply:vi.fn()}));
vi.mock('@/lib/onlinePoker/tournamentSetup',async original=>({...await original<typeof import('@/lib/onlinePoker/tournamentSetup')>(),applySetupIntent:(...args:unknown[])=>h.apply(...args)}));
const actor='11111111-1111-4111-8111-111111111111',club='22222222-2222-4222-8222-222222222222',tour='33333333-3333-4333-8333-333333333333',backend='https://test.example',key=setupIntentKey(actor,backend,club,tour),client={} as Parameters<typeof useTournamentSetup>[0],selection={maxSeats:9,anteMode:'big-blind' as const,shortStackPriority:'blinds_first' as const};
const view=()=>parseSetupView({version:1,actorId:actor,clubId:club,tournamentId:tour,phase:'not_prepared',runtimeEpoch:null,rules:null,levels:[{level:1,smallBlind:'100',bigBlind:'200',ante:'200',durationSeconds:1200,isBreak:false}],levelsReady:true,startingStack:'20000',liveStatus:'registering',tournamentStatus:'registering',sourceClosed:false,confirmedEntryCount:4,physicalTableCount:2,boundTableCount:0,fundingLocked:false,activated:false},actor,club,tour);
beforeEach(()=>{localStorage.clear();h.apply.mockReset();Object.defineProperty(document,'hidden',{configurable:true,value:false});Object.defineProperty(navigator,'onLine',{configurable:true,value:true});Object.defineProperty(navigator,'locks',{configurable:true,value:{request:(_key:string,options:unknown,work?:()=>unknown)=>Promise.resolve().then(()=>typeof options==='function'?options():work())}});});afterEach(cleanup);
describe('durable Floor setup lifecycle',()=>{
 it.each([false,true])('saves before dispatch and survives loading while retiring denied=%s',async denied=>{
  const v=view(),refresh=vi.fn();let done:(value:unknown)=>void;h.apply.mockImplementation(()=>new Promise(resolve=>{done=resolve;}));
  const hook=renderHook(({v,denied})=>useTournamentSetup(client,v,backend,{actorId:actor,clubId:club,tournamentId:tour,denied},refresh),{initialProps:{v:v as ReturnType<typeof view>|null,denied:false}});
  act(()=>{void hook.result.current.begin('prepare',selection,JSON.stringify(v));});await waitFor(()=>expect(h.apply).toHaveBeenCalledTimes(1));const saved=localStorage.getItem(key);expect(saved).not.toBeNull();
  hook.rerender({v:null,denied});hook.rerender({v,denied});await act(async()=>{done({status:'prepared'});});
  if(denied)expect(localStorage.getItem(key)).toBe(saved);else await waitFor(()=>expect(localStorage.getItem(key)).toBeNull());
 });
 it('keeps the original request after unknown response, then clears only after an exact terminal rejection proof',async()=>{
  const v=view(),refresh=vi.fn();h.apply.mockRejectedValueOnce(Error('lost reply'));const hook=renderHook(()=>useTournamentSetup(client,v,backend,{actorId:actor,clubId:club,tournamentId:tour,denied:false},refresh));
  await act(async()=>{await hook.result.current.begin('prepare',selection,JSON.stringify(v));});const saved=JSON.parse(localStorage.getItem(key)!);expect(hook.result.current.issue).toContain('Chưa xác minh');
  h.apply.mockResolvedValueOnce({status:'rejected',reason:'tournament_setup_levels_changed'});await act(async()=>{await hook.result.current.resume();});expect(h.apply.mock.calls[1][1]).toEqual(saved);expect(localStorage.getItem(key)).toBeNull();expect(hook.result.current.notice).toContain('chưa được áp dụng');expect(refresh).toHaveBeenCalled();
 });
 it('refuses a stale visible configuration before persisting a replacement request',async()=>{
  const v=view(),refresh=vi.fn(),hook=renderHook(()=>useTournamentSetup(client,{...v,confirmedEntryCount:5},backend,{actorId:actor,clubId:club,tournamentId:tour,denied:false},refresh));
  await act(async()=>{await hook.result.current.begin('prepare',selection,JSON.stringify(v));});expect(h.apply).not.toHaveBeenCalled();expect(localStorage.getItem(key)).toBeNull();
 });
});
