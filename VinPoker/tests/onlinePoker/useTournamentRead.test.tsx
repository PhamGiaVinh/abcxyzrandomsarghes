import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {afterEach,describe,it,expect,vi} from 'vitest';
import {useTournamentRead} from '@/lib/onlinePoker/useTournamentRead';
const pending=<T,>()=>{let resolve!:(value:T)=>void,reject!:(e:Error)=>void;const promise=new Promise<T>((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
afterEach(()=>{cleanup();vi.useRealTimers();});
describe('tournament read lifecycle',()=>{
 it('uses the controlled table polling interval',async()=>{vi.useFakeTimers();const read=vi.fn().mockResolvedValue('current');renderHook(()=>useTournamentRead('one',read,2000));await act(async()=>vi.advanceTimersByTimeAsync(2001));expect(read).toHaveBeenCalledTimes(2);});
 it('expires a stalled read and permits the next poll without reviving its late result',async()=>{
  vi.useFakeTimers();const old=pending<string>(),read=vi.fn().mockReturnValueOnce(old.promise).mockResolvedValue('current');
  const {result}=renderHook(()=>useTournamentRead('one',read));await act(async()=>vi.advanceTimersByTimeAsync(12001));expect(result.current.status).toBe('error');
  await act(async()=>vi.advanceTimersByTimeAsync(3000));expect(result.current.data).toBe('current');await act(async()=>old.resolve('stale'));expect(result.current.data).toBe('current');
 });
 it('drops a late authorized reply after a newer denied read',async()=>{
  const old=pending<string>(),denied=pending<string>(),read=vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(denied.promise);
  const {result}=renderHook(()=>useTournamentRead('actor/table/epoch',read));
  act(()=>result.current.refresh());await act(async()=>denied.reject(Object.assign(Error('denied'),{code:'42501'})));
  expect(result.current.status).toBe('error');await act(async()=>old.resolve('private'));expect(result.current.status).toBe('error');expect(result.current.data).toBeNull();
 });
 it('hides old scope during render, before a new response arrives',async()=>{
  const next=pending<string>(),read=vi.fn().mockResolvedValueOnce('old private').mockReturnValue(next.promise);
  const {result,rerender}=renderHook(({scope})=>useTournamentRead(scope,read),{initialProps:{scope:'one'}});await waitFor(()=>expect(result.current.data).toBe('old private'));
  rerender({scope:'two'});expect(result.current.data).toBeNull();expect(result.current.status).toBe('loading');await act(async()=>next.resolve('new'));expect(result.current.data).toBe('new');
 });
 it('clears views and aborts while hidden, then verifies again on return',async()=>{
  let aborted=false;const read=vi.fn(async(signal:AbortSignal)=>{signal.addEventListener('abort',()=>{aborted=true;});return 'private';});
  Object.defineProperty(document,'hidden',{configurable:true,value:false});const {result}=renderHook(()=>useTournamentRead('one',read));await waitFor(()=>expect(result.current.status).toBe('ready'));
  Object.defineProperty(document,'hidden',{configurable:true,value:true});act(()=>document.dispatchEvent(new Event('visibilitychange')));expect(result.current.data).toBeNull();expect(result.current.status).toBe('loading');expect(aborted).toBe(true);
  Object.defineProperty(document,'hidden',{configurable:true,value:false});act(()=>document.dispatchEvent(new Event('visibilitychange')));await waitFor(()=>expect(result.current.status).toBe('ready'));expect(read).toHaveBeenCalledTimes(2);
 });
});
