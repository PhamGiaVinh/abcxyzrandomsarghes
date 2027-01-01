import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import {useTournamentResult} from '@/lib/onlinePoker/useTournamentResult';
import {resultIntentKey} from '@/lib/onlinePoker/tournamentResult';
const h=vi.hoisted(()=>({read:vi.fn(),apply:vi.fn()}));
vi.mock('@/lib/onlinePoker/tournamentResult',async original=>({...await original<typeof import('@/lib/onlinePoker/tournamentResult')>(),readResultReceipt:(...args:unknown[])=>h.read(...args),applyResultIntent:(...args:unknown[])=>h.apply(...args)}));
const id='11111111-1111-4111-8111-111111111111',backend='https://test.example',key=resultIntentKey(id,backend,id,id);
const intent={version:1,actorId:id,backend,clubId:id,tournamentId:id,requestId:id,operation:'lock',resultId:null,payload:{caseId:id,runtimeEpoch:'2',ranks:[{entryId:id,position:1}],reason:'TD review'}};
const client={} as Parameters<typeof useTournamentResult>[0],identity={actorId:id,clubId:id,tournamentId:id,denied:false};
beforeEach(()=>{h.read.mockReset();h.apply.mockReset();localStorage.clear();Object.defineProperty(document,'hidden',{configurable:true,value:false});Object.defineProperty(navigator,'onLine',{configurable:true,value:true});Object.defineProperty(navigator,'locks',{configurable:true,value:{request:(_key:string,options:unknown,work?:()=>unknown)=>Promise.resolve().then(()=>typeof options==='function'?options():work())}});localStorage.setItem(key,JSON.stringify(intent));});afterEach(cleanup);
describe('result original-request recovery',()=>{
 it('retires a never-applied original lock only after server proof that an immutable result already exists',async()=>{
  h.read.mockResolvedValue({kind:'not_applied'});const refresh=vi.fn(),{result}=renderHook(()=>useTournamentResult(client,null,backend,identity,refresh));
  await act(async()=>result.current.resume());expect(h.apply).not.toHaveBeenCalled();expect(localStorage.getItem(key)).toBeNull();expect(result.current.notice).toContain('chưa được ghi');
 });
 it('recovers a committed original proof without another write',async()=>{
  h.read.mockResolvedValue({kind:'confirmed'});const refresh=vi.fn(),{result}=renderHook(()=>useTournamentResult(client,null,backend,identity,refresh));
  await act(async()=>result.current.resume());expect(h.read.mock.calls[0][1]).toEqual(intent);expect(h.apply).not.toHaveBeenCalled();expect(localStorage.getItem(key)).toBeNull();expect(refresh).toHaveBeenCalled();
 });
 it('keeps the original key on current authority denial',async()=>{
  h.read.mockRejectedValue(Error('denied'));const refresh=vi.fn(),{result}=renderHook(()=>useTournamentResult(client,null,backend,identity,refresh));
  await act(async()=>result.current.resume());expect(localStorage.getItem(key)).toBe(JSON.stringify(intent));expect(h.apply).not.toHaveBeenCalled();
 });
 it('retires a missing-proof continuation when hidden and preserves the journal after a late write reply',async()=>{
  h.read.mockResolvedValue({kind:'missing'});let finish:(value:unknown)=>void;h.apply.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
  const refresh=vi.fn(),{result}=renderHook(()=>useTournamentResult(client,null,backend,identity,refresh));act(()=>{void result.current.resume();});await waitFor(()=>expect(h.apply).toHaveBeenCalledTimes(1));
  act(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
  await act(async()=>finish({kind:'confirmed'}));expect(localStorage.getItem(key)).toBe(JSON.stringify(intent));
 });
});
