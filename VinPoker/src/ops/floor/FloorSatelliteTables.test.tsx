import {cleanup,render,screen} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import FloorSatelliteTables from './FloorSatelliteTables';
const m=vi.hoisted(()=>({rpc:vi.fn(),actor:'11111111-1111-4111-8111-111111111111',tour:'33333333-3333-4333-8333-333333333333',club:'44444444-4444-4444-8444-444444444444',session:{access_token:'local-test'}}));
vi.mock('./FloorSatelliteSetup',()=>({default:()=>null}));
vi.mock('@/integrations/supabase/SupabaseClientContext',()=>{const client={rpc:(...args:unknown[])=>({abortSignal:()=>m.rpc(...args)})};return{useSupabaseClient:()=>client,useSupabaseBackendScope:()=> 'isolated-test'};});
vi.mock('@/ops/auth/OpsAuthProvider',()=>({useOpsAuth:()=>({user:{id:m.actor},session:m.session,loading:false})}));
vi.mock('@/lib/onlinePoker/tournamentReads',async original=>({...await original<typeof import('@/lib/onlinePoker/tournamentReads')>(),TOURNAMENT_PLAY_UI_ENABLED:true}));
const response=()=>({data:{version:1,status:'prepared',actorId:m.actor,clubId:m.club,tournamentId:m.tour,tournamentName:'Satellite',phase:'paused',runtimeEpoch:'1',tables:[{tableId:'22222222-2222-4222-8222-222222222222',tableEpoch:'1',name:null,tableNumber:91,status:'open',maxSeats:9,tournamentTableId:m.tour,tableSessionId:m.tour}]},error:null});
afterEach(cleanup);beforeEach(()=>{m.rpc.mockReset();});
const view=()=>render(<MemoryRouter><FloorSatelliteTables tournamentId={m.tour} clubId={m.club}/></MemoryRouter>);
describe('Floor controlled table links',()=>{
 it('links the server bound physical table with its canonical number',async()=>{m.rpc.mockResolvedValue(response());view();expect(await screen.findByRole('link',{name:'Mở bàn 91'})).toHaveAttribute('href','/poker/table/22222222-2222-4222-8222-222222222222');});
 it('does not show an empty-table success on permission failure',async()=>{m.rpc.mockResolvedValue({data:null,error:{code:'42501'}});view();expect(await screen.findByRole('alert')).toHaveTextContent('quyền');expect(screen.queryByText('Chưa có bàn được liên kết.')).not.toBeInTheDocument();expect(screen.queryByRole('link')).not.toBeInTheDocument();});
 it('refuses a table list from another club',async()=>{m.rpc.mockResolvedValue({...response(),data:{...response().data,clubId:m.tour}});view();expect(await screen.findByRole('alert')).toBeInTheDocument();expect(screen.queryByRole('link')).not.toBeInTheDocument();});
 it('distinguishes an unprepared tournament',async()=>{m.rpc.mockResolvedValue({...response(),data:{...response().data,status:'not_prepared',tables:[]}});view();expect(await screen.findByText('Giải chưa được thiết lập để chơi trên bàn trực tuyến.')).toBeInTheDocument();});
});
