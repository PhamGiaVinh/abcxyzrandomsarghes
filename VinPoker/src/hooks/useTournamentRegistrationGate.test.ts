import {act,renderHook,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import type {SupabaseClient} from '@supabase/supabase-js';
import {useTournamentRegistrationGate} from './useTournamentRegistrationGate';
const tour='22222222-2222-4222-8222-222222222222';
const row={id:tour,status:'live',live_status:'registering',registration_closed_at:null,deleted_at:null};
function source(read:()=>Promise<{data:unknown;error:unknown}>){
 const signals:AbortSignal[]=[];const query={select:vi.fn(()=>query),eq:vi.fn(()=>query),abortSignal:vi.fn((signal:AbortSignal)=>{signals.push(signal);return query;}),maybeSingle:vi.fn(read)};
 return {client:{from:vi.fn(()=>query)} as unknown as Pick<SupabaseClient,'from'>,query,signals};
}
afterEach(()=>vi.useRealTimers());
it.each([{registration_closed_at:'2026-12-08T07:00:00Z'},{status:'completed'},{status:'cancelled'},{live_status:'finished'},{deleted_at:'2026-12-08T07:00:00Z'}])('reflects explicit server closure %j',async(change)=>{
 const s=source(async()=>({data:{...row,...change},error:null}));const {result}=renderHook(()=>useTournamentRegistrationGate(s.client,tour));
 expect(result.current.state).toBe('loading');await waitFor(()=>expect(result.current.state).toBe('closed'));
 expect(s.query.eq).toHaveBeenCalledWith('id',tour);
});
it.each([{data:null,error:null},{data:{...row,id:'other'},error:null},{data:{...row,registration_closed_at:'bad'},error:null},{data:row,error:{message:'offline'}}])('does not treat missing or unverified metadata as open',async(response)=>{
 const s=source(async()=>response);const {result}=renderHook(()=>useTournamentRegistrationGate(s.client,tour));await waitFor(()=>expect(result.current.state).toBe('unavailable'));
});
it('rechecks the server on focus and explicit refresh without deriving financial results',async()=>{
 const read=vi.fn().mockResolvedValue({data:row,error:null}),s=source(read);const {result}=renderHook(()=>useTournamentRegistrationGate(s.client,tour));await waitFor(()=>expect(result.current.state).toBe('open'));
 read.mockResolvedValue({data:{...row,registration_closed_at:'2026-12-08T07:00:00Z'},error:null});act(()=>window.dispatchEvent(new Event('focus')));await waitFor(()=>expect(result.current.state).toBe('closed'));
 read.mockResolvedValue({data:null,error:{message:'offline'}});act(()=>result.current.refresh());expect(result.current.state).toBe('loading');await waitFor(()=>expect(result.current.state).toBe('unavailable'));
});
it('retires an old session read synchronously and aborts its transport',async()=>{
 let finish!:(v:{data:unknown;error:unknown})=>void;const read=vi.fn().mockImplementationOnce(()=>new Promise(r=>{finish=r;})).mockResolvedValue({data:{...row,status:'completed'},error:null}),s=source(read);
 const {result,rerender}=renderHook(({session})=>useTournamentRegistrationGate(s.client,tour,true,session),{initialProps:{session:1}});rerender({session:2});expect(result.current.state).toBe('loading');expect(s.signals[0].aborted).toBe(true);
 await waitFor(()=>expect(result.current.state).toBe('closed'));await act(async()=>finish({data:row,error:null}));expect(result.current.state).toBe('closed');
});
