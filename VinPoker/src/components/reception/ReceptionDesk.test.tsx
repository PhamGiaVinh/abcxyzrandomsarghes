import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {beforeEach,describe,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({rpc:vi.fn(),actor:'reception-a'}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:f.rpc}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:f.actor},session:{access_token:f.actor},loading:false})}));
vi.mock('@/components/cashier/MemberHandoffPanel',()=>({default:({clubId,memberId,buyinIntentId,onUnavailable}:{clubId:string;memberId?:string;buyinIntentId?:string;onUnavailable?:()=>void})=><div><p>{buyinIntentId?`registration-handoff:${clubId}:${buyinIntentId}`:`handoff:${clubId}:${memberId}`}</p><button onClick={onUnavailable}>{buyinIntentId?'TEST registration handoff denied':'TEST member handoff denied'}</button></div>}));
vi.mock('./ReceptionProfilePanel',()=>({default:({onUnavailable}:{onUnavailable:()=>void})=><button onClick={onUnavailable}>TEST profile denied</button>}));
vi.mock('./ReceptionRegistrationIdentityPanel',()=>({default:({clubId,intentId,playerId,onUnavailable}:{clubId:string;intentId:string;playerId:string;onUnavailable?:()=>void})=><div><p>{`identity:${clubId}:${intentId}:${playerId}`}</p><button onClick={onUnavailable}>TEST identity handoff denied</button></div>}));
import {persistIdentityIntent,readIdentityJournal} from './registrationIdentityIntent';
import ReceptionDesk from './ReceptionDesk';
const clubs=[{club_id:'a',club_name:'CLB A',can_manage_staff:false},{club_id:'b',club_name:'CLB B',can_manage_staff:false}];
const hit={id:'m1',club_id:'a',full_name:'TEST Guest',member_card_id:'CARD-1',phone:'090TEST',cccd:'CCCD-TEST',avatar_url:'/linked.jpg'};
const waiting={source_kind:'v04_intent',source_id:'00000000-0000-4000-8000-000000000011',club_id:'a',
 tournament_id:'00000000-0000-4000-8000-000000000012',player_id:'00000000-0000-4000-8000-000000000013',
 reference_code:'VINQ-NIGHT-TEST',player_name:'TEST App Guest',tournament_name:'TEST Tomorrow',
 registered_at:'2026-12-08T16:11:20Z',tournament_start:'2026-12-09T02:00:00Z',source_status:'open',member_id:null,
 stage:'waiting',intent_id:'00000000-0000-4000-8000-000000000011',registration_id:null,accepted:true,member_card_id:null};
async function search(){await screen.findByRole('combobox');await act(async()=>{fireEvent.change(screen.getByLabelText('Tìm khách'),{target:{value:'TEST'}});fireEvent.click(screen.getByRole('button',{name:'Tìm khách'}));});}
describe('reception desk scoped reads',()=>{
 it.each(['revoked','retained','failed','reload'])('reconciles only this actor’s denied identity drafts on scope check (%s)',async mode=>{
  const uuid=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
  const backend='https://reception.example.test',a=uuid(1),b=uuid(2);
  const row={backend,actor:uuid(3),club:a,intent:uuid(4),player:uuid(5),id:uuid(6),cccd:'000000000077',note:'TEST',reason:'TEST',jpeg:null,revision:0};
  const others=[{...row,club:b},{...row,actor:uuid(7)},{...row,backend:'https://other.example.test'}];
  const prior=f.actor;f.actor=row.actor;vi.stubEnv('VITE_SUPABASE_URL',backend);
  const locks=Object.getOwnPropertyDescriptor(navigator,'locks');
  Object.defineProperty(navigator,'locks',{configurable:true,value:{request:async(_key:string,fn:()=>unknown)=>fn()}});
  try{
   localStorage.clear();localStorage.setItem('vinpoker:registration-identity:v1:broken','{}');
   for(const item of [row,...others])persistIdentityIntent(localStorage,item);
   const allowed=clubs.map((c,i)=>({...c,club_id:i?b:a}));
   f.rpc.mockResolvedValueOnce({data:mode==='reload'?allowed.slice(1):allowed,error:null})
    .mockResolvedValue(mode==='failed'?{error:Error()}:{data:mode==='retained'?allowed:allowed.slice(1),error:null});
   render(<ReceptionDesk/>);await screen.findByRole('combobox');
   if(mode!=='reload'){
    fireEvent(window,new Event('offline'));
    expect(readIdentityJournal(localStorage,row)?.state).toBe('pending');
    await act(async()=>{fireEvent(window,new Event('online'));});
   }
   await waitFor(()=>expect(readIdentityJournal(localStorage,row)?.state).toBe(mode==='revoked'||mode==='reload'?'redacted':'pending'));
   for(const item of others)expect(readIdentityJournal(localStorage,item)?.state).toBe('pending');
  }finally{
   localStorage.clear();f.actor=prior;vi.unstubAllEnvs();
   if(locks)Object.defineProperty(navigator,'locks',locks);else Reflect.deleteProperty(navigator,'locks');
  }
 });
 it.each(['retained','revoked'])('keeps the desk private across offline and reconnect (%s)',async mode=>{
  let resolve!:(value:unknown)=>void;
  const stale=new Promise(done=>{resolve=done;});
  let scopes=0;
  f.rpc.mockImplementation(async(name:string)=>{
   if(name==='reception_club_scope_v1'){
    scopes++;
    if(scopes===2)return stale;
    return {data:scopes===1||mode==='retained'?clubs:clubs.slice(1),error:null};
   }
   return {data:name==='lookup_reception_registrations_v1'?{club_id:'a',rows:[waiting],has_more:false}:{club_id:'a',hits:[hit],has_more:false},error:null};
  });
  render(<ReceptionDesk/>);await search();
  expect(await screen.findByText('CCCD-TEST')).toBeVisible();
  fireEvent.focus(window);
  fireEvent(window,new Event('offline'));
  await act(async()=>resolve({data:clubs,error:null}));
  expect(screen.getByText('CCCD-TEST')).not.toBeVisible();
  expect(scopes).toBe(2);
  fireEvent(window,new Event('online'));
  if(mode==='retained'){
   await waitFor(()=>expect(screen.getByText('CCCD-TEST')).toBeVisible());
   expect(screen.getByLabelText('Tìm khách')).toHaveValue('TEST');
  }else{
   await screen.findByText(/Chưa xác minh được quyền Lễ tân/);
   expect(screen.queryByText('CCCD-TEST')).toBeNull();
   expect(screen.queryByText('VINQ-NIGHT-TEST')).toBeNull();
  }
  expect(scopes).toBe(3);
 });
 it.each(['revoked','retained','offline'])('rechecks the active club on return (%s)',async mode=>{
  let resolve!:(value:unknown)=>void;
  const pending=new Promise(done=>{resolve=done;});
  let initial=true;
  f.rpc.mockImplementation(async(name:string)=>{
   if(name==='reception_club_scope_v1')return initial?{data:clubs,error:null}:pending;
   return {data:name==='lookup_reception_registrations_v1'?{club_id:'a',rows:[waiting],has_more:false}:{club_id:'a',hits:[hit],has_more:false},error:null};
  });
  render(<ReceptionDesk/>);await search();initial=false;
  expect(await screen.findByText('CCCD-TEST')).toBeVisible();
  fireEvent.focus(window);
  expect(screen.getByText('CCCD-TEST')).not.toBeVisible();
  await act(async()=>resolve(mode==='offline'?{error:Error()}:{data:mode==='retained'?clubs:clubs.slice(1),error:null}));
  if(mode==='retained'){
   expect(screen.getByText('CCCD-TEST')).toBeVisible();
   expect(screen.getByLabelText('Tìm khách')).toHaveValue('TEST');
  }else{
   await screen.findByText(/Chưa xác minh được quyền Lễ tân/);
   expect(screen.queryByText('CCCD-TEST')).toBeNull();
   expect(screen.queryByText('VINQ-NIGHT-TEST')).toBeNull();
   expect(screen.queryByRole('combobox')).toBeNull();
  }
 });
 it.each(['visible','late','denied'])('retires old results when the search changes (%s)',async mode=>{
  let finish!:()=>void;
  const wait=new Promise<void>(resolve=>{finish=resolve;});
  f.rpc.mockImplementation(async(name:string)=>{
   if(name==='reception_club_scope_v1')return {data:clubs,error:null};
   if(mode!=='visible')await wait;
   if(mode==='denied'&&name==='lookup_reception_members_v1')return {data:null,error:{code:'PT403'}};
   return {data:name==='lookup_reception_registrations_v1'?{club_id:'a',rows:[waiting],has_more:true}:{club_id:'a',hits:[hit],has_more:true},error:null};
  });
  render(<ReceptionDesk/>);await search();
  if(mode==='visible'){await screen.findByText('VINQ-NIGHT-TEST');await screen.findByText('CCCD-TEST');}
  fireEvent.change(screen.getByLabelText('Tìm khách'),{target:{value:'Another guest'}});
  await act(async()=>finish());
  if(mode==='denied')await screen.findByText(/Chưa xác minh được quyền Lễ tân/);
  else expect(screen.getByRole('button',{name:'Tìm khách'})).toBeEnabled();
  expect(screen.queryByText('VINQ-NIGHT-TEST')).toBeNull();
  expect(screen.queryByText('CCCD-TEST')).toBeNull();
  expect(screen.queryByText(/Đang hiển thị 30 khách/)).toBeNull();
 });
 it.each(['lookup_reception_members_v1','lookup_reception_registrations_v1'])('closes an open form immediately when %s denies while the other request is pending',async denied=>{
  vi.stubEnv('VITE_SUPABASE_URL','http://127.0.0.1:54321');
  try{
   let finish!:(value:unknown)=>void;
   const pending=new Promise(resolve=>{finish=resolve;});
   f.rpc.mockImplementation(async(name:string)=>name==='reception_club_scope_v1'?{data:clubs,error:null}:
    name===denied?{data:null,error:{code:'PT403'}}:pending);
   render(<ReceptionDesk/>);
   fireEvent.click(await screen.findByRole('button',{name:'Tạo hồ sơ khách mới'}));
   expect(screen.getByLabelText('Họ tên khách')).toBeVisible();
   await search();
   await screen.findByText(/Chưa xác minh được quyền Lễ tân/);
   expect(screen.queryByLabelText('Họ tên khách')).toBeNull();
   await act(async()=>finish({data:{club_id:'a',rows:[waiting],hits:[hit],has_more:false},error:null}));
   expect(screen.queryByLabelText('Tìm khách')).toBeNull();
   expect(screen.queryByText('VINQ-NIGHT-TEST')).toBeNull();
  }finally{vi.unstubAllEnvs();}
 });

 it.each(['member','registration','identity'])('evicts both customer sources when %s handoff loses current authority',async(subject)=>{
  f.rpc.mockImplementation(async(name:string)=>({data:name==='reception_club_scope_v1'?clubs:
   name==='lookup_reception_registrations_v1'?{club_id:'a',rows:[waiting],has_more:false}:{club_id:'a',hits:[hit],has_more:false},error:null}));
  render(<ReceptionDesk/>);await search();await screen.findByText('VINQ-NIGHT-TEST');await screen.findByText('CCCD-TEST');
  fireEvent.click(screen.getByRole('button',{name:'TEST '+subject+' handoff denied'}));await screen.findByRole('alert');
  expect(screen.queryByText('VINQ-NIGHT-TEST')).toBeNull();expect(screen.queryByText('TEST Guest')).toBeNull();
  expect(screen.queryByText('CCCD-TEST')).toBeNull();expect(screen.queryByRole('img')).toBeNull();
  expect(screen.queryByText('Không tìm thấy khách trong CLB này.')).toBeNull();
 });
 beforeEach(()=>{vi.unstubAllEnvs();f.actor='reception-a';f.rpc.mockReset();f.rpc.mockImplementation(async(name:string)=>({data:name==='reception_club_scope_v1'?clubs:
  name==='lookup_reception_registrations_v1'?{club_id:'a',rows:[],has_more:false}:{club_id:'a',hits:[hit],has_more:false},error:null}));});
 it('uses only the reception RPC and exact member identity for handoff',async()=>{
  render(<ReceptionDesk/>);await search();await screen.findByText('CARD-1',{exact:false});
  expect(screen.getByText('CCCD-TEST')).toBeTruthy();expect(screen.getByRole('img')).toHaveAttribute('src','/linked.jpg');
  expect(screen.getByText('handoff:a:m1')).toBeTruthy();expect(f.rpc.mock.calls.map(c=>c[0])).toEqual(['reception_club_scope_v1','lookup_reception_members_v1','lookup_reception_registrations_v1']);
  expect(f.rpc).toHaveBeenCalledWith('lookup_reception_members_v1',{p_club_id:'a',p_term:'TEST'});
 });
 it('offers guest photo recovery for the selected exact member when portraits are enabled',async()=>{
  vi.stubEnv('VITE_CLUB_PLAYER_PORTRAITS','true');
  render(<ReceptionDesk/>);await search();await screen.findByText('TEST Guest');
  expect(screen.getByRole('button',{name:'Ảnh hồ sơ khách'})).toBeTruthy();
  expect(f.rpc.mock.calls.map(c=>c[0])).toEqual(['reception_club_scope_v1','lookup_reception_members_v1','lookup_reception_registrations_v1']);
 });
 it('rejects a member from another club even when the envelope matches',async()=>{
  f.rpc.mockResolvedValueOnce({data:clubs,error:null}).mockResolvedValueOnce({data:{club_id:'a',hits:[{...hit,club_id:'b'}],has_more:false},error:null});
  render(<ReceptionDesk/>);await search();await screen.findByRole('alert');expect(screen.queryByText('TEST Guest')).toBeNull();
 });
 it('discards a late search after changing clubs',async()=>{
  let resolve!:(v:unknown)=>void;f.rpc.mockResolvedValueOnce({data:clubs,error:null}).mockImplementationOnce(()=>new Promise(r=>resolve=r));
  render(<ReceptionDesk/>);await search();await waitFor(()=>expect(f.rpc).toHaveBeenCalledTimes(3));
  fireEvent.change(screen.getByRole('combobox'),{target:{value:'b'}});await act(async()=>resolve({data:{club_id:'a',hits:[hit],has_more:false},error:null}));
  expect(screen.queryByText('TEST Guest')).toBeNull();expect(screen.getByLabelText('Tìm khách')).toHaveValue('');
 });
 it('removes previous customer data immediately when the authenticated actor changes',async()=>{
  const view=render(<ReceptionDesk/>);await search();await screen.findByText('TEST Guest');
  f.actor='reception-b';f.rpc.mockResolvedValueOnce({data:[],error:null});view.rerender(<ReceptionDesk/>);
  expect(screen.queryByText('TEST Guest')).toBeNull();await screen.findByText('Bạn chưa được phân công Lễ tân tại CLB nào.');
 });
 it('does not turn unavailable scope into an empty assignment',async()=>{
  f.rpc.mockResolvedValueOnce({data:null,error:{message:'unavailable'}});render(<ReceptionDesk/>);
  await screen.findByRole('alert');expect(screen.queryByText('Bạn chưa được phân công Lễ tân tại CLB nào.')).toBeNull();
 });
 it.each([
  ['lookup_reception_members_v1','PT403'],
  ['lookup_reception_registrations_v1','42501'],
  ['lookup_reception_members_v1','PGRST301'],
 ])('closes the desk on %s denial and verifies scope before reopening (%s)',async(source,code)=>{
  render(<ReceptionDesk requestedClub="a"/>);await search();await screen.findByText('TEST Guest');
  f.rpc.mockImplementation(async(name:string)=>name===source?{data:null,error:{code}}:
   {data:name==='reception_club_scope_v1'?[]:name==='lookup_reception_members_v1'
    ?{club_id:'a',hits:[hit],has_more:false}:{club_id:'a',rows:[waiting],has_more:false},error:null});
  await search();
  await screen.findByRole('alert');
  expect(screen.queryByLabelText('Tìm khách')).toBeNull();
  expect(screen.queryByText('TEST Guest')).toBeNull();
  expect(screen.queryByText('VINQ-NIGHT-TEST')).toBeNull();
  expect(screen.queryByText(/Tạo hồ sơ khách mới/)).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Thử lại'}));
  await screen.findByText(/Bạn không còn quyền/);
  expect(screen.queryByLabelText('Tìm khách')).toBeNull();
  expect(f.rpc.mock.calls.filter(c=>c[0]==='reception_club_scope_v1')).toHaveLength(2);
 });
 it('keeps the desk available for retry on an ordinary lookup error',async()=>{
  render(<ReceptionDesk/>);await screen.findByRole('combobox');
  f.rpc.mockResolvedValueOnce({data:null,error:{code:'57014'}});
  await search();await screen.findByRole('alert');
  expect(screen.getByLabelText('Tìm khách')).toHaveValue('TEST');
  await search();await screen.findByText('TEST Guest');
 });
 it('clears previously visible customer details when a later lookup is denied',async()=>{
  render(<ReceptionDesk/>);await search();await screen.findByText('TEST Guest');
  f.rpc.mockResolvedValueOnce({data:null,error:{code:'PT403'}});await search();await screen.findByRole('alert');
  expect(screen.queryByText('CCCD-TEST')).toBeNull();expect(screen.queryByText('handoff:a:m1')).toBeNull();
 });
 it('rejects duplicate member IDs instead of rendering ambiguous handoff targets',async()=>{
  f.rpc.mockResolvedValueOnce({data:clubs,error:null}).mockResolvedValueOnce({data:{club_id:'a',hits:[hit,hit],has_more:false},error:null});
  render(<ReceptionDesk/>);await search();await screen.findByRole('alert');expect(screen.queryByText('TEST Guest')).toBeNull();
 });
 it('shows server expiry only on the matching request for guests with the same name',async()=>{
  const id='00000000-0000-4000-8000-000000000021';
  const rows=[{...waiting,intent_expired:false,accepted:false},
   {...waiting,source_id:id,intent_id:id,player_id:'00000000-0000-4000-8000-000000000023',
    reference_code:'VINQ-OLD',intent_expired:true,accepted:false}];
  f.rpc.mockImplementation(async(name:string)=>({data:name==='reception_club_scope_v1'?clubs:
   name==='lookup_reception_registrations_v1'?{club_id:'a',rows,has_more:false}:
   {club_id:'a',hits:[],has_more:false},error:null}));
  render(<ReceptionDesk/>);await search();
  const expired=(await screen.findByText('VINQ-OLD')).closest('li');
  const active=screen.getByText('VINQ-NIGHT-TEST').closest('li');
  expect(expired).toHaveTextContent('Yêu cầu đã hết hạn.');
  expect(expired).not.toHaveTextContent('Khách chưa xác nhận báo giá.');
  expect(active).not.toHaveTextContent('Yêu cầu đã hết hạn.');
  expect(active).toHaveTextContent('Khách chưa xác nhận báo giá.');
 });
 it('shows an accepted app registration without inventing a member from the same name',async()=>{
  const registration={source_kind:'v04_intent',source_id:'00000000-0000-4000-8000-000000000011',club_id:'a',
   tournament_id:'00000000-0000-4000-8000-000000000012',player_id:'00000000-0000-4000-8000-000000000013',
   reference_code:'VINQ-NIGHT-TEST',player_name:'TEST App Guest',tournament_name:'TEST Tomorrow',
   registered_at:'2026-12-08T16:11:20Z',tournament_start:'2026-12-09T02:00:00Z',source_status:'open',member_id:null,
   stage:'waiting',intent_id:'00000000-0000-4000-8000-000000000011',registration_id:null,accepted:true,member_card_id:null};
  f.rpc.mockImplementation(async(name:string)=>({data:name==='reception_club_scope_v1'?clubs:
   name==='lookup_reception_registrations_v1'?{club_id:'a',rows:[registration],has_more:false}:
   {club_id:'a',hits:[{...hit,full_name:'TEST App Guest'}],has_more:false},error:null}));
  render(<ReceptionDesk/>);await search();await screen.findByText('VINQ-NIGHT-TEST');
  expect(screen.getByRole('region',{name:'Hàng chờ đăng ký'})).toHaveTextContent('VINQ-NIGHT-TEST');
  expect(screen.getByRole('region',{name:'Đã đăng ký'})).not.toHaveTextContent('VINQ-NIGHT-TEST');
  expect(screen.getByText('TEST Tomorrow')).toBeTruthy();
  expect(screen.getByText('registration-handoff:a:00000000-0000-4000-8000-000000000011')).toBeTruthy();
  expect(screen.getByText('identity:a:00000000-0000-4000-8000-000000000011:00000000-0000-4000-8000-000000000013')).toBeTruthy();
  expect(screen.getByText('handoff:a:m1')).toBeTruthy();
  expect(screen.queryByText('handoff:a:00000000-0000-4000-8000-000000000013')).toBeNull();
  expect(f.rpc.mock.calls.some(c=>/create|find_or_create|pay|record|seat/.test(c[0]))).toBe(false);
 });
 it('does not report no registrations when the registration source is unavailable',async()=>{
  f.rpc.mockImplementation(async(name:string)=>name==='lookup_reception_registrations_v1'
   ?{data:null,error:{code:'42501'}}:{data:name==='reception_club_scope_v1'?clubs:{club_id:'a',hits:[],has_more:false},error:null});
  render(<ReceptionDesk/>);await search();await screen.findByRole('alert');
  expect(screen.queryByText('Không tìm thấy khách trong CLB này.')).toBeNull();
 });
 it('separates server-paid registrations from accepted-but-unpaid waiting requests',async()=>{
  const paid={...waiting,source_kind:'registration',source_id:'00000000-0000-4000-8000-000000000021',
   registration_id:'00000000-0000-4000-8000-000000000021',stage:'registered',reference_code:'VINQ-PAID-TEST',accepted:null};
  f.rpc.mockImplementation(async(name:string)=>({data:name==='reception_club_scope_v1'?clubs:
   name==='lookup_reception_registrations_v1'?{club_id:'a',rows:[waiting,paid],has_more:false}:{club_id:'a',hits:[],has_more:false},error:null}));
  render(<ReceptionDesk/>);await search();await screen.findByText('VINQ-PAID-TEST');
  expect(screen.getByRole('region',{name:'Hàng chờ đăng ký'})).toHaveTextContent('VINQ-NIGHT-TEST');
  expect(screen.getByRole('region',{name:'Hàng chờ đăng ký'})).not.toHaveTextContent('VINQ-PAID-TEST');
  expect(screen.getByRole('region',{name:'Đã đăng ký'})).toHaveTextContent('VINQ-PAID-TEST');
  expect(screen.getByRole('region',{name:'Đã đăng ký'})).not.toHaveTextContent('VINQ-NIGHT-TEST');
 });
 it.each([
  ['foreign club',[{...waiting,club_id:'b'}]],
  ['duplicate source',[waiting,waiting]],
  ['uncommitted intent marked registered',[{...waiting,stage:'registered'}]],
 ])('rejects %s registration results at the response boundary',async(_label,rows)=>{
  f.rpc.mockImplementation(async(name:string)=>({data:name==='reception_club_scope_v1'?clubs:
   name==='lookup_reception_registrations_v1'?{club_id:'a',rows,has_more:false}:{club_id:'a',hits:[],has_more:false},error:null}));
  render(<ReceptionDesk/>);await search();await screen.findByRole('alert');
  expect(screen.queryByText('VINQ-NIGHT-TEST')).toBeNull();
  expect(screen.queryByText('Không tìm thấy khách trong CLB này.')).toBeNull();
 });
 it('clears registration data too when a customer operation reports lost authority',async()=>{
  f.rpc.mockImplementation(async(name:string)=>({data:name==='reception_club_scope_v1'?clubs:
   name==='lookup_reception_registrations_v1'?{club_id:'a',rows:[waiting],has_more:false}:{club_id:'a',hits:[hit],has_more:false},error:null}));
  render(<ReceptionDesk/>);await search();await screen.findByText('VINQ-NIGHT-TEST');
  fireEvent.click(screen.getByRole('button',{name:'TEST profile denied'}));
  await screen.findByRole('alert');expect(screen.queryByText('VINQ-NIGHT-TEST')).toBeNull();
 });
});

it('selects only an authorized notice club and refuses a fallback when unavailable',async()=>{
 f.rpc.mockResolvedValue({data:clubs,error:null});
 const view=render(<ReceptionDesk requestedClub="b"/>);
 expect((await screen.findByRole('combobox') as HTMLSelectElement).value).toBe('b');
 view.rerender(<ReceptionDesk requestedClub="missing"/>);
 await screen.findByText(/không còn quyền tại CLB/);
 expect(screen.queryByLabelText('Tìm khách')).toBeNull();
});
