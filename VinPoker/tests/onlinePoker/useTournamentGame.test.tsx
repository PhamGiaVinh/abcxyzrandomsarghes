import {act,cleanup,renderHook} from '@testing-library/react';
import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import {useTournamentGame} from '@/lib/onlinePoker/useTournamentGame';
import {intentKey} from '@/lib/onlinePoker/tournamentIntent';
import type {TournamentFrame} from '@/lib/onlinePoker/tournamentFrame';
const h=vi.hoisted(()=>({submit:vi.fn(),resolve:vi.fn(),startResolve:vi.fn()}));
vi.mock('@/lib/onlinePoker/tournamentGame',async original=>({...await original<typeof import('@/lib/onlinePoker/tournamentGame')>(),submitTournamentIntent:(...args:unknown[])=>h.submit(...args),resolveTournamentAction:(...args:unknown[])=>h.resolve(...args),resolveTournamentStart:(...args:unknown[])=>h.startResolve(...args)}));
const actor='11111111-1111-4111-8111-111111111111',table='22222222-2222-4222-8222-222222222222',hand='33333333-3333-4333-8333-333333333333',page='44444444-4444-4444-8444-444444444444',backend='https://test.example',key=intentKey(actor,backend,table),client={} as Parameters<typeof useTournamentGame>[0];
const frame=()=>({context:{actorId:actor,tableId:table,tournament:{operator:true,phase:'paused',runtimeEpoch:'1',tableEpoch:'1'}},seats:[{seat_no:1,user_id:actor,stack:'20000',status:'sitting',entryStatus:'seated',displayName:null},{seat_no:2,user_id:hand,stack:'20000',status:'sitting',entryStatus:'seated',displayName:null}]}) as TournamentFrame;
beforeEach(()=>{
 localStorage.clear();h.submit.mockReset();h.resolve.mockReset();h.startResolve.mockReset();Object.defineProperty(document,'hidden',{configurable:true,value:false});Object.defineProperty(navigator,'onLine',{configurable:true,value:true});
 Object.defineProperty(navigator,'locks',{configurable:true,value:{request:(_key:string,options:unknown,callback?:()=>unknown)=>Promise.resolve().then(()=>{if(typeof options==='function')return options();if((options as {signal?:AbortSignal}).signal?.aborted)throw new DOMException('Aborted','AbortError');return callback();})}});
});afterEach(cleanup);
describe('controlled game intent lifecycle',()=>{
 it('saves before one double-click dispatch, retains an unknown reply across remount and explicitly recovers the original key',async()=>{
  const refresh=vi.fn();h.submit.mockImplementation(async()=>{expect(localStorage.getItem(key)).not.toBeNull();throw Error('network');});
  const first=renderHook(()=>useTournamentGame(client,frame(),backend,page,refresh));await act(async()=>Promise.all([first.result.current.start(),first.result.current.start()]));
  expect(h.submit).toHaveBeenCalledTimes(1);const original=h.submit.mock.calls[0][1],raw=localStorage.getItem(key);expect(JSON.parse(raw).requestId).toBe(original.requestId);first.unmount();
  const next=renderHook(()=>useTournamentGame(client,frame(),backend,page,refresh));expect(h.submit).toHaveBeenCalledTimes(1);expect(next.result.current.journal.intent.requestId).toBe(original.requestId);
  h.startResolve.mockResolvedValue({kind:'confirmed',handId:hand});await act(async()=>next.result.current.resume());expect(h.startResolve.mock.calls[0][1]).toEqual(original);expect(h.submit).toHaveBeenCalledTimes(1);expect(localStorage.getItem(key)).toBeNull();
 });
 it('keeps a durable unknown intent when an old success arrives after the page is hidden',async()=>{
  let done:(value:unknown)=>void;h.submit.mockImplementation(()=>new Promise(resolve=>{done=resolve;}));const refresh=vi.fn(),hook=renderHook(()=>useTournamentGame(client,frame(),backend,page,refresh));let pending:Promise<void>;
  await act(async()=>{pending=hook.result.current.start();await Promise.resolve();await Promise.resolve();});const raw=localStorage.getItem(key);expect(raw).not.toBeNull();
  await act(async()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));done({kind:'confirmed',handId:hand});await pending;});
  expect(localStorage.getItem(key)).toBe(raw);expect(refresh).not.toHaveBeenCalled();
 });
 it('does not dispatch when durable cross-tab persistence is unavailable',async()=>{
  Object.defineProperty(navigator,'locks',{configurable:true,value:undefined});const refresh=vi.fn(),hook=renderHook(()=>useTournamentGame(client,frame(),backend,page,refresh));await act(async()=>hook.result.current.start());
  expect(h.submit).not.toHaveBeenCalled();expect(localStorage.getItem(key)).toBeNull();expect(hook.result.current.issue).toBeTruthy();
 });
});
