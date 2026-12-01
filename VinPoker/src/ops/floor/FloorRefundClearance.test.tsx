import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {beforeEach,describe,expect,it,vi} from 'vitest';
import FloorRefundClearance from './FloorRefundClearance';

const m=vi.hoisted(()=>({rpc:vi.fn(),actor:'10000000-0000-4000-8000-000000000001',club:'20000000-0000-4000-8000-000000000001',tour:'30000000-0000-4000-8000-000000000001'}));
vi.mock('@/integrations/supabase/SupabaseClientContext',()=>{const client={rpc:(...args:unknown[])=>({abortSignal:()=>m.rpc(...args)})};return{useSupabaseClient:()=>client};});
vi.mock('@/ops/opsMutations',()=>({OPS_CASHIER_MUTATIONS_ENABLED:true,OPS_FLOOR_REFUND_CLEARANCE_ENABLED:true,assertMutationOk:vi.fn()}));
vi.mock('@/ops/auth/OpsAuthProvider',()=>({useOpsAuth:()=>({user:{id:m.actor},session:{access_token:'test-session'},loading:false})}));
vi.mock('@/ops/workspace/TournamentOpsProvider',()=>({useTournamentOps:()=>({snapshot:{tournamentId:m.tour,clubId:m.club}})}));
const row={id:'40000000-0000-4000-8000-000000000001',registration_id:'50000000-0000-4000-8000-000000000001',player_name:'PRIVATE REFUND PLAYER',reference_code:'PRIVATE-REF',amount:100000,reason:'TEST refund reason',status:'requested'};
const response=()=>({data:{ok:true,actor_id:m.actor,club_id:m.club,tournament_id:m.tour,rows:[row]},error:null});
function task<T>(){let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>resolve=r);return{promise,resolve};}
beforeEach(()=>{m.rpc.mockReset();m.actor='10000000-0000-4000-8000-000000000001';m.club='20000000-0000-4000-8000-000000000001';m.tour='30000000-0000-4000-8000-000000000001';Object.defineProperty(document,'hidden',{configurable:true,value:false});});
describe('Floor refund read scope',()=>{
 it('hides prior rows immediately when actor changes and ignores an old response',async()=>{
  const pending=task<ReturnType<typeof response>>();m.rpc.mockReturnValueOnce(Promise.resolve(response())).mockReturnValue(pending.promise);const view=render(<FloorRefundClearance/>);await screen.findByText(row.player_name);
  m.actor='10000000-0000-4000-8000-000000000002';view.rerender(<FloorRefundClearance/>);expect(screen.queryByText(row.player_name)).not.toBeInTheDocument();
  await act(async()=>pending.resolve({data:{...response().data,actor_id:'10000000-0000-4000-8000-000000000001'},error:null}));expect(screen.queryByText(row.player_name)).not.toBeInTheDocument();
 });
 it('clears private rows on hide and only reads on resume',async()=>{
  m.rpc.mockResolvedValue(response());render(<FloorRefundClearance/>);await screen.findByText(row.player_name);Object.defineProperty(document,'hidden',{configurable:true,value:true});fireEvent(document,new Event('visibilitychange'));expect(screen.queryByText(row.player_name)).not.toBeInTheDocument();
  Object.defineProperty(document,'hidden',{configurable:true,value:false});fireEvent(document,new Event('visibilitychange'));await screen.findByText(row.player_name);expect(m.rpc.mock.calls.every(c=>c[0]==='cashier_floor_refunds_v1')).toBe(true);
 });
 it('does not retain rows when the new scoped read is denied',async()=>{
  const denied=task<ReturnType<typeof response>>();m.rpc.mockReturnValueOnce(Promise.resolve(response())).mockReturnValue(denied.promise);const view=render(<FloorRefundClearance/>);await screen.findByText(row.player_name);m.tour='30000000-0000-4000-8000-000000000002';view.rerender(<FloorRefundClearance/>);await act(async()=>denied.resolve({data:{ok:false,error:'actor_not_allowed'}as never,error:null}));await waitFor(()=>expect(screen.queryByText(row.player_name)).not.toBeInTheDocument());
 });
});
