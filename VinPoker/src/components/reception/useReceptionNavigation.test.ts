import {act,renderHook,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {useReceptionNavigation} from './useReceptionNavigation';
const m=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:(name:string)=>{const q={abortSignal:()=>q,then:(r:(v:unknown)=>unknown,j:(e:unknown)=>unknown)=>m.rpc(name).then(r,j)};return q;}}}));
const session={access_token:'synthetic-session'},clubs=[{club_id:'club-a',club_name:'TEST Club',can_manage_staff:false}];
beforeEach(()=>{vi.stubEnv('VITE_RECEPTION_DESK_V1','true');m.rpc.mockReset();m.rpc.mockResolvedValue({data:clubs,error:null});});
afterEach(()=>vi.unstubAllEnvs());
describe('reception navigation is a verified affordance',()=>{
 it.each(['false','TRUE','1'])('makes no call with an unapproved flag %s',value=>{
  vi.stubEnv('VITE_RECEPTION_DESK_V1',value);const h=renderHook(()=>useReceptionNavigation('actor',session));expect(h.result.current).toBe(false);expect(m.rpc).not.toHaveBeenCalled();
 });
 it('requires an authenticated session before reading scope',()=>{
  const h=renderHook(()=>useReceptionNavigation('actor',null));expect(h.result.current).toBe(false);expect(m.rpc).not.toHaveBeenCalled();
 });
 it('shows the entry for a reception-only scoped club and removes it on a denied refresh',async()=>{
  const h=renderHook(()=>useReceptionNavigation('actor',session));await waitFor(()=>expect(h.result.current).toBe(true));expect(m.rpc).toHaveBeenCalledWith('reception_club_scope_v1');
  m.rpc.mockResolvedValue({data:null,error:{code:'PT403'}});await act(async()=>window.dispatchEvent(new Event('focus')));await waitFor(()=>expect(h.result.current).toBe(false));
 });
 it('never retains another actor entry when an old response arrives late',async()=>{
  let finish!:(v:unknown)=>void;m.rpc.mockImplementationOnce(()=>new Promise(r=>finish=r));
  const h=renderHook(({actor,s})=>useReceptionNavigation(actor,s),{initialProps:{actor:'a',s:session}});
  await waitFor(()=>expect(m.rpc).toHaveBeenCalledTimes(1));
  m.rpc.mockResolvedValue({data:[],error:null});h.rerender({actor:'b',s:{access_token:'next'}});
  await act(async()=>finish({data:clubs,error:null}));expect(h.result.current).toBe(false);
 });
 it('rejects malformed scope instead of treating it as authority',async()=>{
  m.rpc.mockResolvedValue({data:[{club_id:'club-a'}],error:null});const h=renderHook(()=>useReceptionNavigation('actor',session));await waitFor(()=>expect(m.rpc).toHaveBeenCalled());expect(h.result.current).toBe(false);
 });
});
