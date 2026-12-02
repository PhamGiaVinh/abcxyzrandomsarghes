import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import FloorSatelliteSetup from './FloorSatelliteSetup';
import {parseSetupView,setupIntentKey,captureSetupIntent} from '@/lib/onlinePoker/tournamentSetup';
const h=vi.hoisted(()=>({read:vi.fn(),apply:vi.fn(),backend:'https://test.example' as string|null}));
vi.mock('@/integrations/supabase/SupabaseClientContext',()=>{const client={};return{useSupabaseClient:()=>client,useSupabaseBackendScope:()=>h.backend};});
vi.mock('@/lib/onlinePoker/tournamentSetup',async original=>({...await original<typeof import('@/lib/onlinePoker/tournamentSetup')>(),readSetupView:(...args:unknown[])=>h.read(...args),applySetupIntent:(...args:unknown[])=>h.apply(...args)}));
const actor='11111111-1111-4111-8111-111111111111',club='22222222-2222-4222-8222-222222222222',tour='33333333-3333-4333-8333-333333333333',key=setupIntentKey(actor,'https://test.example',club,tour);
const initial=()=>parseSetupView({version:1,actorId:actor,clubId:club,tournamentId:tour,phase:'not_prepared',runtimeEpoch:null,rules:null,levels:[{level:1,smallBlind:'100',bigBlind:'200',ante:'200',durationSeconds:1200,isBreak:false}],levelsReady:true,startingStack:'20000',liveStatus:'registering',tournamentStatus:'registering',sourceClosed:false,confirmedEntryCount:4,physicalTableCount:2,boundTableCount:0,fundingLocked:false,activated:false},actor,club,tour);
beforeEach(()=>{localStorage.clear();h.backend='https://test.example';h.read.mockReset();h.apply.mockReset();Object.defineProperty(document,'hidden',{configurable:true,value:false});Object.defineProperty(navigator,'onLine',{configurable:true,value:true});Object.defineProperty(navigator,'locks',{configurable:true,value:{request:(_key:string,options:unknown,work?:()=>unknown)=>Promise.resolve().then(()=>typeof options==='function'?options():work())}});});afterEach(cleanup);
const mount=()=>render(<FloorSatelliteSetup scope="test-session" actorId={actor} clubId={club} tournamentId={tour}/>);
describe('Floor Satellite setup controls',()=>{
 it('labels awaiting TD as an authorized lifecycle and hides new setup mutations',async()=>{
  const v=initial(),rules=captureSetupIntent(v,'https://test.example',tour,'prepare',{maxSeats:9,anteMode:'big-blind',shortStackPriority:'blinds_first'}).rules;
  h.read.mockResolvedValue(parseSetupView({...v,phase:'awaiting_td',runtimeEpoch:'2',rules,activated:true,boundTableCount:2,fundingLocked:true,sourceClosed:true},actor,club,tour));mount();
  expect(await screen.findByText('Chờ TD chốt kết quả · 2 bàn đã liên kết')).toBeInTheDocument();for(const name of['Lưu cấu hình chơi','Liên kết bàn chơi đã xếp','Kích hoạt giải trực tuyến'])expect(screen.queryByRole('button',{name})).not.toBeInTheDocument();
 });
 it('keeps the Floor page usable and refuses setup when backend identity is missing',()=>{
  h.backend=null;mount();expect(screen.getByRole('alert')).toHaveTextContent('kết nối');expect(h.read).not.toHaveBeenCalled();expect(h.apply).not.toHaveBeenCalled();
 });
 it('shows labeled server structure and preserves a lost committed preparation for original-key recovery after reload',async()=>{
  h.read.mockResolvedValue(initial());h.apply.mockRejectedValueOnce(Error('lost reply'));const first=mount();const button=await screen.findByRole('button',{name:'Lưu cấu hình chơi'});expect(screen.getByLabelText('Số ghế tối đa mỗi bàn')).toBeInTheDocument();fireEvent.change(screen.getByLabelText('Số ghế tối đa mỗi bàn'),{target:{value:'8'}});fireEvent.click(button);
  await waitFor(()=>expect(h.apply).toHaveBeenCalledTimes(1));const original=JSON.parse(localStorage.getItem(key)!);expect(original.rules.maxSeats).toBe(8);expect(original.rules.levels[0].bigBlind).toBe('200');first.unmount();
  h.read.mockResolvedValue({...initial(),phase:'prepared',runtimeEpoch:'1',rules:original.rules});h.apply.mockResolvedValueOnce({status:'prepared'});mount();fireEvent.click(await screen.findByRole('button',{name:'Kiểm tra yêu cầu thiết lập đã lưu'}));await waitFor(()=>expect(localStorage.getItem(key)).toBeNull());expect(h.apply.mock.calls[1][1]).toEqual(original);expect(await screen.findByText('Đã lưu cấu hình chơi và danh sách entry của giải.')).toBeInTheDocument();
 });
 it('shows a confirmed rejection and permits fresh configuration without claiming preparation succeeded',async()=>{
  h.read.mockResolvedValue(initial());h.apply.mockResolvedValueOnce({status:'rejected',reason:'tournament_setup_levels_changed'});mount();fireEvent.click(await screen.findByRole('button',{name:'Lưu cấu hình chơi'}));expect(await screen.findByText(/Yêu cầu chưa được áp dụng/)).toBeInTheDocument();expect(localStorage.getItem(key)).toBeNull();expect(screen.queryByText('Đã lưu cấu hình chơi và danh sách entry của giải.')).not.toBeInTheDocument();
 });
 it('hides all setup mutations when current-role verification fails',async()=>{
  h.read.mockRejectedValue(Object.assign(Error('denied'),{code:'42501'}));mount();expect(await screen.findByRole('alert')).toHaveTextContent('quyền');expect(screen.queryByRole('button',{name:'Lưu cấu hình chơi'})).not.toBeInTheDocument();expect(screen.queryByRole('button',{name:'Kích hoạt giải trực tuyến'})).not.toBeInTheDocument();expect(h.apply).not.toHaveBeenCalled();
 });
 it('shows the frozen configuration and prevents activation when current blinds differ',async()=>{
  const v=initial(),rules=captureSetupIntent(v,'https://test.example',tour,'prepare',{maxSeats:8,anteMode:'big-blind',shortStackPriority:'blinds_first'}).rules;
  h.read.mockResolvedValue({...v,phase:'prepared',runtimeEpoch:'1',rules,boundTableCount:2,fundingLocked:true,sourceClosed:true,levels:[{...v.levels[0],bigBlind:'400'}]});mount();
  expect(await screen.findByText(/Cấu trúc hiện tại khác cấu hình đã lưu/)).toBeInTheDocument();expect(screen.getByText(/Đã lưu: 8 ghế/)).toBeInTheDocument();expect(screen.getByRole('button',{name:'Kích hoạt giải trực tuyến'})).toBeDisabled();
 });
});
