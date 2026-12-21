import {cleanup,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import FloorTournamentWorkspace from './FloorTournamentWorkspace';

const state=vi.hoisted(()=>({
  stale:false, conflict:null as string|null, enabled:true,
  snapshot:{clubId:'11111111-1111-4111-8111-111111111111',tournamentId:'22222222-2222-4222-8222-222222222222'},
  actor:'33333333-3333-4333-8333-333333333333', rpc:vi.fn(),
}));
vi.mock('@/ops/workspace/TournamentOpsProvider',()=>({useTournamentOps:()=>state}));
vi.mock('@/ops/auth/OpsAuthProvider',()=>({useOpsAuth:()=>({user:{id:state.actor},session:{access_token:'local-test'},loading:false})}));
vi.mock('@/pages/ops/OpsTables',()=>({default:()=> <div>Physical tables</div>}));
vi.mock('@/pages/ops/OpsTournamentCockpit',()=>({default:()=>null}));
vi.mock('@/components/cashier/tournament-live/TrackerFloorAlertLane',()=>({TrackerFloorAlertLane:()=>null}));
vi.mock('./FloorRefundClearance',()=>({default:()=>null}));
vi.mock('@/integrations/supabase/SupabaseClientContext',()=>{
  const client={rpc:(...args:unknown[])=>({abortSignal:(signal:AbortSignal)=>state.rpc(...args,signal)})};
  return {useSupabaseClient:()=>client,useSupabaseBackendScope:()=> 'https://example.supabase.co'};
});
vi.mock('@/lib/onlinePoker/tournamentReads',async original=>({
  ...await original<typeof import('@/lib/onlinePoker/tournamentReads')>(),
  get TOURNAMENT_PLAY_UI_ENABLED(){return state.enabled;},
}));
const view=()=> <MemoryRouter><FloorTournamentWorkspace section="tables"/></MemoryRouter>;
beforeEach(()=>{
  state.stale=false; state.conflict=null; state.enabled=true;
  state.rpc.mockReset().mockResolvedValue({data:null,error:{code:'42501'}});
});
afterEach(cleanup);

it('leaves physical tables available without Satellite reads while disabled',()=>{
  state.enabled=false;
  render(view());
  expect(screen.getByText('Physical tables')).toBeVisible();
  expect(state.rpc).not.toHaveBeenCalled();
});
it.each(['stale','conflict'])('drops Satellite controls and reads fresh scope after %s',async reason=>{
  const page=render(view());
  const setup=()=>state.rpc.mock.calls.filter(([name])=>name==='op_tournament_get_setup_v1');
  await waitFor(()=>expect(setup()).toHaveLength(1));
  expect(setup()[0][1]).toEqual({p_tournament_id:state.snapshot.tournamentId,p_expected_actor_id:state.actor,p_expected_club_id:state.snapshot.clubId});
  if(reason==='stale')state.stale=true;
  else state.conflict='revision_changed';
  page.rerender(view());
  expect(screen.queryByLabelText('Thiết lập giải trực tuyến')).toBeNull();
  expect(screen.getByText('Physical tables')).toBeVisible();
  state.stale=false; state.conflict=null;
  page.rerender(view());
  await waitFor(()=>expect(setup()).toHaveLength(2));
  await waitFor(()=>expect(screen.getAllByRole('alert').length).toBeGreaterThanOrEqual(2));
  expect(state.rpc.mock.calls.map(([name])=>name).sort()).toEqual([
    'op_tournament_get_setup_v1','op_tournament_get_setup_v1',
    'op_tournament_list_tables_v1','op_tournament_list_tables_v1',
  ]);
});
