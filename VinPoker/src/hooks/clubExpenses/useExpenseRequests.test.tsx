import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {PropsWithChildren} from 'react';
const ids=vi.hoisted(()=>({actor:'11e8da2a-350c-4628-b0f9-999a20b81817',club:'e1960000-0000-4000-8000-000000000010',other:'8a2173c6-22c6-4ca8-8925-532b9f869fb3'}));
const f=vi.hoisted(()=>({rpc:vi.fn(),header:vi.fn(),auth:{user:{id:'11e8da2a-350c-4628-b0f9-999a20b81817'},session:{access_token:'SYNTHETIC_A'},loading:false}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>f.auth}));
vi.mock('@/integrations/supabase/client',()=>{const client={rpc(...args:unknown[]){
 if(this!==client)throw Error('RPC_CLIENT_RECEIVER_LOST');
 const result=Promise.resolve(f.rpc(...args));return Object.assign(result,{abortSignal:()=>result,setHeader:(name:string,value:string)=>{f.header(name,value);return result;}});
}};return {supabase:client};});
import {useExpenseRequests} from './useExpenseRequests';
const clients:QueryClient[]=[];
const command={kind:'submit' as const,category:'supplies' as const,amountVnd:10000,incurredAt:'2026-12-05T12:00:00+07:00',description:'LOCAL TEST supplies'};
const writes=()=>f.rpc.mock.calls.filter(([name])=>name==='submit_club_expense_request_v1');
function reply(name:string,args:Record<string,unknown>){
 if(name==='list_club_expense_requests_v1')return {data:{kind:'club_expense_requests_v1',actor_id:f.auth.user.id,club_id:args.p_club_id,can_review:true,rows:[],has_more:false,next_cursor:null},error:null};
 return {data:{status:'ok',request_id:args.p_request_id,state:'submitted',revision:1,idempotent:false},error:null};
}
function mount(enabled=true,selected:string|null=null){const client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});clients.push(client);return renderHook(({selected:target}:{selected:string|null}={selected})=>useExpenseRequests(ids.club,target,enabled),{initialProps:{selected},wrapper:({children}:PropsWithChildren)=><QueryClientProvider client={client}>{children}</QueryClientProvider>});}
beforeEach(()=>{sessionStorage.clear();f.rpc.mockReset();f.header.mockReset();f.rpc.mockImplementation(reply);f.auth={user:{id:ids.actor},session:{access_token:'SYNTHETIC_A'},loading:false};});
afterEach(()=>{cleanup();clients.splice(0).forEach(c=>c.clear());vi.restoreAllMocks();vi.useRealTimers();});
it('does not read or write while the critical feature is disabled',async()=>{
 const v=mount(false);await act(async()=>{await expect(v.result.current.execute(command)).rejects.toThrow();});expect(f.rpc).not.toHaveBeenCalled();
});
it('preserves the actual SDK client receiver for reads and writes',async()=>{
 const v=mount();await act(async()=>{await expect(v.result.current.execute(command)).resolves.toMatchObject({status:'ok'});});
 expect(writes()).toHaveLength(1);
});
it('pins requests to the UI session instead of the mutable SDK default',async()=>{
 const v=mount();await act(async()=>{await v.result.current.execute(command);});
 expect(f.header).toHaveBeenCalledWith('Authorization','Bearer SYNTHETIC_A');
 expect(f.header.mock.calls.every(([,value])=>value==='Bearer SYNTHETIC_A')).toBe(true);
});
it('keeps an unknown submitted intent across remount and retries the exact same UUID',async()=>{
 f.rpc.mockImplementation((name,args)=>name==='submit_club_expense_request_v1'?Promise.reject(Error('lost')):reply(name,args));
 const a=mount();await act(async()=>{await expect(a.result.current.execute(command)).rejects.toThrow();});const key=writes()[0][1].p_request_id;a.unmount();
 f.rpc.mockImplementation(reply);const b=mount();expect(b.result.current.pending?.requestId).toBe(key);
 await act(async()=>{await b.result.current.execute();});expect(writes()[1][1].p_request_id).toBe(key);expect(b.result.current.pending).toBeNull();
});
it('refuses changed content while an earlier outcome is unknown',async()=>{
 f.rpc.mockImplementation((name,args)=>name==='submit_club_expense_request_v1'?Promise.reject(Error('lost')):reply(name,args));const v=mount();
 await act(async()=>{await expect(v.result.current.execute(command)).rejects.toThrow();await expect(v.result.current.execute({...command,amountVnd:20000})).rejects.toThrow();});expect(writes()).toHaveLength(1);
});
it('does not acknowledge a contradictory receipt for another request',async()=>{
 f.rpc.mockImplementation((name,args)=>name==='submit_club_expense_request_v1'?{data:{status:'ok',request_id:ids.other,state:'submitted',revision:1,idempotent:false},error:null}:reply(name,args));
 const v=mount();await act(async()=>{await expect(v.result.current.execute(command)).rejects.toThrow();});expect(v.result.current.pending).not.toBeNull();
});
it('requires durable storage before sending a write',async()=>{
 const v=mount();vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw Error('unavailable');});
 await act(async()=>{await expect(v.result.current.execute(command)).rejects.toThrow();});expect(writes()).toHaveLength(0);
});
it('blocks a captured writer after the actor changes',async()=>{
 const v=mount(),old=v.result.current.execute;f.auth={...f.auth,user:{id:ids.other}};v.rerender();
 await act(async()=>{await expect(old(command)).rejects.toThrow();});expect(writes()).toHaveLength(0);
});
it('blocks a captured writer after its workspace unmounts',async()=>{
 const v=mount(),old=v.result.current.execute;v.unmount();
 await act(async()=>{await expect(old(command)).rejects.toThrow();});expect(writes()).toHaveLength(0);
});
it('does not send a captured review after selecting another request',async()=>{
 const v=mount(true,ids.club),old=v.result.current.execute;v.rerender({selected:ids.other});
 await act(async()=>{await expect(old({kind:'review',requestId:ids.club,expectedRevision:1,decision:'approved',reason:''})).rejects.toThrow();});
 expect(f.rpc.mock.calls.filter(([name])=>name==='review_club_expense_request_v1')).toHaveLength(0);
});
it('discards a late receipt after same-actor session replacement and preserves recovery identity',async()=>{
 let finish!:(value:unknown)=>void;f.rpc.mockImplementation((name,args)=>name==='submit_club_expense_request_v1'?new Promise(r=>finish=r):reply(name,args));
 const v=mount();let outcome!:Promise<unknown>;await act(async()=>{outcome=v.result.current.execute(command).catch(e=>e);});const request=writes()[0][1].p_request_id;
 f.auth={...f.auth,session:{access_token:'SYNTHETIC_B'}};v.rerender();
 await act(async()=>{finish({data:{status:'ok',request_id:request,state:'submitted',revision:1,idempotent:false},error:null});await outcome;});
 expect(await outcome).toBeInstanceOf(Error);expect(v.result.current.pending?.requestId).toBe(request);
});
it('rejects a list packet for a different actor rather than exposing cached rows',async()=>{
 f.rpc.mockImplementation((name,args)=>{const r=reply(name,args);return name==='list_club_expense_requests_v1'?{...r,data:{...r.data,actor_id:ids.other}}:r;});const v=mount();
 await waitFor(()=>expect(v.result.current.list.isError).toBe(true));expect(v.result.current.list.data).toBeUndefined();
});
it('reconciles a committed receipt without sending another write',async()=>{
 f.rpc.mockImplementation((name,args)=>name==='submit_club_expense_request_v1'?Promise.reject(Error('lost')):reply(name,args));
 const v=mount();await act(async()=>{await expect(v.result.current.execute(command)).rejects.toThrow();});const id=writes()[0][1].p_request_id;
 const receipt={status:'ok',request_id:id,state:'submitted',revision:1,idempotent:false};
 const snapshot={category:'supplies',amount_vnd:10000,incurred_at:command.incurredAt,description:command.description,state:'submitted',revision:1,recorded_expense_id:null};
 const packet={kind:'club_expense_request_v1',actor_id:ids.actor,club_id:ids.club,can_review:true,
  request:{...snapshot,id,club_id:ids.club,submitted_by:ids.actor,created_at:command.incurredAt},
  events:[{revision:1,actor_id:ids.actor,action:'submitted',created_at:command.incurredAt,reason:null,snapshot}],
  events_has_more:false,next_before_revision:null,intent_receipt:receipt,intent_observed:true};
 f.rpc.mockImplementation((name,args)=>name==='get_club_expense_request_v1'?{data:packet,error:null}:reply(name,args));
 await act(async()=>{await expect(v.result.current.reconcile()).resolves.toMatchObject({request_id:id});});
 expect(writes()).toHaveLength(1);expect(v.result.current.pending).toBeNull();
});
it('keeps an unobserved receipt unknown and preserves the original intent',async()=>{
 f.rpc.mockImplementation((name,args)=>name==='submit_club_expense_request_v1'?Promise.reject(Error('lost')):reply(name,args));
 const v=mount();await act(async()=>{await expect(v.result.current.execute(command)).rejects.toThrow();});const id=writes()[0][1].p_request_id;
 f.rpc.mockImplementation((name,args)=>name==='get_club_expense_request_v1'?{data:{kind:'club_expense_request_v1',actor_id:ids.actor,club_id:ids.club,can_review:true,
  request:null,events:[],events_has_more:false,next_before_revision:null,intent_receipt:null,intent_observed:false},error:null}:reply(name,args));
 await act(async()=>{await expect(v.result.current.reconcile()).resolves.toBeNull();});
 expect(v.result.current.pending?.requestId).toBe(id);expect(writes()).toHaveLength(1);
});
it('clears a fresh stale-revision intent on an explicit HTTP-conflict rollback without retrying it',async()=>{
 const snapshot={category:'supplies',amount_vnd:10000,incurred_at:command.incurredAt,description:command.description,state:'submitted',revision:1,recorded_expense_id:null};
 const packet={kind:'club_expense_request_v1',actor_id:ids.actor,club_id:ids.club,can_review:true,
  request:{...snapshot,id:ids.other,club_id:ids.club,submitted_by:ids.actor,created_at:command.incurredAt},
  events:[{revision:1,actor_id:ids.actor,action:'submitted',created_at:command.incurredAt,reason:null,snapshot}],
  events_has_more:false,next_before_revision:null,intent_receipt:null,intent_observed:false};
 f.rpc.mockImplementation((name,args)=>name==='get_club_expense_request_v1'?{data:packet,error:null}
  :name==='review_club_expense_request_v1'?{data:null,error:{code:'PT409'}}:reply(name,args));
 const v=mount(true,ids.other);await waitFor(()=>expect(v.result.current.detail.isSuccess).toBe(true));
 await act(async()=>{await expect(v.result.current.execute({kind:'review',requestId:ids.other,expectedRevision:1,decision:'approved',reason:''})).rejects.toThrow();});
 expect(v.result.current.pending).toBeNull();expect(f.rpc.mock.calls.filter(([name])=>name==='review_club_expense_request_v1')).toHaveLength(1);
});
it('keeps a timed-out write unknown even when its late success arrives',async()=>{
 let finish!:(value:unknown)=>void;
 f.rpc.mockImplementation((name,args)=>name==='submit_club_expense_request_v1'?new Promise(r=>finish=r):reply(name,args));
 const v=mount();await waitFor(()=>expect(v.result.current.list.isSuccess).toBe(true));vi.useFakeTimers();
 let outcome!:Promise<unknown>;
 await act(async()=>{outcome=v.result.current.execute(command).catch(e=>e);});const id=writes()[0][1].p_request_id;
 await act(async()=>{await vi.advanceTimersByTimeAsync(20_001);});expect(await outcome).toBeInstanceOf(Error);
 expect(v.result.current.pending?.requestId).toBe(id);
 await act(async()=>{finish({data:{status:'ok',request_id:id,state:'submitted',revision:1,idempotent:false},error:null});await Promise.resolve();});
 expect(v.result.current.pending?.requestId).toBe(id);expect(writes()).toHaveLength(1);
});
it('blocks an obsolete captured writer after actor A to B to A reentry',async()=>{
 const v=mount();await waitFor(()=>expect(v.result.current.list.isSuccess).toBe(true));const obsolete=v.result.current.execute;
 f.auth={...f.auth,user:{id:ids.other}};v.rerender();await waitFor(()=>expect(v.result.current.list.isSuccess).toBe(true));
 f.auth={...f.auth,user:{id:ids.actor}};v.rerender();
 await act(async()=>{await expect(obsolete(command)).rejects.toThrow();});expect(writes()).toHaveLength(0);
 await act(async()=>{await expect(v.result.current.execute(command)).resolves.toMatchObject({status:'ok'});});expect(writes()).toHaveLength(1);
});
it('does not send a second write while its first outcome is still in flight',async()=>{
 let finish!:(value:unknown)=>void;
 f.rpc.mockImplementation((name,args)=>name==='submit_club_expense_request_v1'?new Promise(r=>finish=r):reply(name,args));const v=mount();let first!:Promise<unknown>;
 await act(async()=>{first=v.result.current.execute(command);});
 await act(async()=>{await expect(v.result.current.execute(command)).rejects.toThrow();});expect(writes()).toHaveLength(1);
 const id=writes()[0][1].p_request_id;await act(async()=>{finish({data:{status:'ok',request_id:id,state:'submitted',revision:1,idempotent:false},error:null});await first;});
 expect(v.result.current.pending).toBeNull();
});
