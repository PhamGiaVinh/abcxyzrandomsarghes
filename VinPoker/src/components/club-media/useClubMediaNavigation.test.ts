import {sessionReadEpoch} from '@/lib/sessionReadEpoch';
import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {useClubMediaNavigation,reportMediaNavigationScope} from './useClubMediaNavigation';
const m=vi.hoisted(()=>({enabled:false,rpc:vi.fn()}));
vi.mock('@/lib/featureFlags',()=>({isClubMediaPublicationEnabled:()=>m.enabled}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:()=>{const q={abortSignal:()=>q,then:(r:(x:unknown)=>unknown,j:(e:unknown)=>unknown)=>m.rpc().then(r,j)};return q;}}}));
const clubs=[{club_id:'59cf0000-0000-4000-8000-000000000011',name:'CLB A',can_publish:true,can_photos:true,can_manage_members:false}],session={access_token:'local-fixture'};
afterEach(()=>cleanup());beforeEach(()=>{m.enabled=false;m.rpc.mockReset();m.rpc.mockResolvedValue({data:{version:1,clubs},error:null});});
describe('club Media navigation',()=>{
 it('expires an idle grant while the next check is pending and stops after denial',async()=>{
  m.enabled=true;
  vi.useFakeTimers();
  try{
   const hook=renderHook(()=>useClubMediaNavigation('actor',session));
   await act(async()=>{await vi.advanceTimersByTimeAsync(0);});
   expect(hook.result.current).toBe(true);
   let finish!:(value:unknown)=>void;
   m.rpc.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
   await act(async()=>{await vi.advanceTimersByTimeAsync(10000);});
   expect(hook.result.current).toBe(false);
   expect(m.rpc).toHaveBeenCalledTimes(2);
   await act(async()=>finish({data:{version:1,clubs:[]},error:null}));
   await act(async()=>{await vi.advanceTimersByTimeAsync(30000);});
   expect(m.rpc).toHaveBeenCalledTimes(2);
   expect(hook.result.current).toBe(false);
  }finally{vi.useRealTimers();}
 });

 it('retires an older navigation read only for the checked session',async()=>{
  m.enabled=true;
  const hook=renderHook(()=>useClubMediaNavigation('actor',session));
  await waitFor(()=>expect(hook.result.current).toBe(true));
  const epoch=sessionReadEpoch(session);
  act(()=>reportMediaNavigationScope(JSON.stringify(['actor',epoch+1]),false));
  expect(hook.result.current).toBe(true);
  let finish!:(value:unknown)=>void;
  m.rpc.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  await act(async()=>{window.dispatchEvent(new Event('focus'));});
  act(()=>reportMediaNavigationScope(JSON.stringify(['actor',epoch]),false));
  await act(async()=>finish({data:{version:1,clubs},error:null}));
  expect(hook.result.current).toBe(false);
  expect(m.rpc).toHaveBeenCalledTimes(2);
 });
 it('stays off without the explicit build flag and makes no request',()=>{const h=renderHook(()=>useClubMediaNavigation('actor',session));expect(h.result.current).toBe(false);expect(m.rpc).not.toHaveBeenCalled();});
 it('admits only a verified current assigned club',async()=>{m.enabled=true;const h=renderHook(()=>useClubMediaNavigation('actor',session));await waitFor(()=>expect(h.result.current).toBe(true));m.rpc.mockResolvedValue({data:{version:1,clubs:[]},error:null});await act(async()=>window.dispatchEvent(new Event('focus')));await waitFor(()=>expect(h.result.current).toBe(false));});
 it('drops cached navigation immediately when actor or session changes',async()=>{m.enabled=true;const h=renderHook(({actor,s})=>useClubMediaNavigation(actor,s),{initialProps:{actor:'a',s:session}});await waitFor(()=>expect(h.result.current).toBe(true));m.rpc.mockReturnValue(new Promise(()=>{}));h.rerender({actor:'b',s:{access_token:'next-fixture'}});expect(h.result.current).toBe(false);});
 it('retires navigation on hide and ignores stale focus reads after restoration',async()=>{
  m.enabled=true;
  const visibility=vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
  try{
   const h=renderHook(()=>useClubMediaNavigation('actor',session));
   await waitFor(()=>expect(h.result.current).toBe(true));
   let resolve!:(v:unknown)=>void;
   m.rpc.mockImplementationOnce(()=>new Promise(r=>{resolve=r;}));
   await act(async()=>{window.dispatchEvent(new Event('focus'));});
   visibility.mockReturnValue('hidden');
   await act(async()=>{document.dispatchEvent(new Event('visibilitychange'));});
   expect(h.result.current).toBe(false);
   m.rpc.mockResolvedValue({data:{version:1,clubs:[]},error:null});
   visibility.mockReturnValue('visible');
   await act(async()=>{document.dispatchEvent(new Event('visibilitychange'));});
   expect(m.rpc).toHaveBeenCalledTimes(3);
   await act(async()=>{resolve({data:{version:1,clubs},error:null});});
   expect(h.result.current).toBe(false);
  }finally{visibility.mockRestore();}
 });
});
