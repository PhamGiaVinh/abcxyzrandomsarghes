import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({rpc:vi.fn(),club:vi.fn(),actor:'reception-a',locked:false}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:f.actor},session:{access_token:f.actor},loading:false})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:(name:string,args:unknown)=>{const q={setHeader:()=>q,abortSignal:()=>q,then:(r:(v:unknown)=>unknown,j:(e:unknown)=>unknown)=>f.rpc(name,args).then(r,j)};return q;},from:()=>{const q={select:()=>q,eq:()=>q,maybeSingle:()=>q,then:(r:(v:unknown)=>unknown,j:(e:unknown)=>unknown)=>f.club().then(r,j)};return q;}}}));
vi.mock('@/components/cashier/MemberCardPreview',()=>({default:({data}:{data:{fullName:string}})=><p>{data.fullName}</p>}));
vi.mock('@/components/cashier/MemberCardBackPreview',()=>({default:()=> <p>TEST card back</p>}));
import ReceptionMemberCreatePanel from './ReceptionMemberCreatePanel';
const member='00000000-0000-4000-8000-000000000001',onCreated=vi.fn(),onUnavailable=vi.fn();
const profile={club_id:'club-a',member_id:member,full_name:'TEST New Guest',phone:'0900000001',cccd:'012345678901',member_card_id:'TEST-NEW',player_user_id:null,version:'a'.repeat(32)};
const key=JSON.stringify(['vinpoker-reception-create-v1','http://127.0.0.1:54321','reception-a','club-a']);
const view=()=> <ReceptionMemberCreatePanel clubId="club-a" onCreated={onCreated} onUnavailable={onUnavailable}/>;
function receipt(args:Record<string,unknown>){return {id:crypto.randomUUID(),actor_id:f.actor,request_id:args.p_request_id,club_id:'club-a',member_id:member,state:'created_print_requested',profile,created_at:'2026-12-06T00:00:00Z',card_issuance:{id:crypto.randomUUID(),actor_id:f.actor,request_id:args.p_request_id,club_id:'club-a',state:'print_requested',reissue_code:'R-TEST',created_at:'2026-12-06T00:00:00Z',reason:args.p_reason,member:{id:member,club_id:'club-a',full_name:'TEST New Guest',member_card_id:'TEST-NEW',player_user_id:null}}};}
function fill(){fireEvent.click(screen.getByRole('button',{name:'Tạo hồ sơ khách mới'}));for(const [label,value] of [['Mã thẻ','TEST-NEW'],['Họ tên khách','TEST New Guest'],['Số điện thoại','0900000001'],['CCCD','012345678901'],['Lý do tạo hồ sơ','TEST arrival']])fireEvent.change(screen.getByLabelText(label),{target:{value}});fireEvent.click(screen.getByRole('button',{name:'Lưu hồ sơ và ghi nhận thẻ'}));}
beforeEach(()=>{vi.stubEnv('VITE_SUPABASE_URL','http://127.0.0.1:54321');localStorage.clear();f.rpc.mockReset();f.club.mockReset();f.club.mockResolvedValue({data:{id:'club-a',name:'TEST Club',cover_url:null,address:null},error:null});f.actor='reception-a';f.locked=false;onCreated.mockReset();onUnavailable.mockReset();Object.defineProperty(navigator,'locks',{configurable:true,value:{request:async(_k:string,_o:unknown,fn:(lock:unknown)=>unknown)=>fn(f.locked?null:{})}});f.rpc.mockImplementation(async(name,args)=>({data:name==='get_reception_member_profile_v1'?profile:receipt(args),error:null}));});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
describe('new guest creation journal',()=>{
 it('persists the intent before write and shows current server data without auto-printing',async()=>{
  const handler=f.rpc.getMockImplementation()!;f.rpc.mockImplementation((name,args)=>{if(name==='create_reception_member_v1')expect(JSON.parse(localStorage.getItem(key)!).args).toEqual(args);return handler(name,args);});const print=vi.spyOn(window,'print').mockImplementation(()=>{});
  try{render(view());fill();await waitFor(()=>expect(onCreated).toHaveBeenCalledWith(profile));expect(localStorage.getItem(key)).toBeNull();expect(print).not.toHaveBeenCalled();expect(screen.getByRole('button',{name:'Xem và in thẻ đã lưu'})).toBeTruthy();}finally{print.mockRestore();}
 });
 it('retains the original request after a lost response and NULL receipt lookup',async()=>{
  f.rpc.mockImplementation((name)=>name==='get_reception_member_creation_v1'?Promise.resolve({data:null,error:null}):Promise.reject(Error('lost')));render(view());fill();await screen.findByText('Có yêu cầu tạo hồ sơ chưa xác nhận kết quả.');const before=localStorage.getItem(key);await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Kiểm tra kết quả'})));expect(localStorage.getItem(key)).toBe(before);expect(f.rpc.mock.calls.filter(c=>c[0]==='create_reception_member_v1')).toHaveLength(1);
 });
 it('does not send when another tab holds the same actor/club lock',async()=>{
  f.locked=true;render(view());fill();await screen.findByRole('alert');expect(f.rpc).not.toHaveBeenCalled();
 });
 it('does not create when durable storage is unavailable',async()=>{
  render(view());const spy=vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw Error('quota');});try{fill();await screen.findByRole('alert');expect(f.rpc).not.toHaveBeenCalled();}finally{spy.mockRestore();}
 });
 it('keeps the journal for a mismatched card receipt',async()=>{
  f.rpc.mockImplementation(async(_name,args)=>({data:{...receipt(args),card_issuance:{...receipt(args).card_issuance,club_id:'foreign'}},error:null}));render(view());fill();await screen.findByText('Có yêu cầu tạo hồ sơ chưa xác nhận kết quả.');expect(localStorage.getItem(key)).not.toBeNull();expect(onCreated).not.toHaveBeenCalled();
 });
 it('treats a confirmed duplicate as a failed insert without automatic retry',async()=>{
  f.rpc.mockResolvedValue({data:null,error:{code:'PT409'}});render(view());fill();await screen.findByRole('alert');await waitFor(()=>expect(localStorage.getItem(key)).toBeNull());expect(onCreated).not.toHaveBeenCalled();expect(f.rpc).toHaveBeenCalledTimes(1);
 });
 it('does not print an old card after the current member name changed',async()=>{
  const print=vi.spyOn(window,'print').mockImplementation(()=>{});try{render(view());fill();await waitFor(()=>expect(onCreated).toHaveBeenCalled());f.rpc.mockResolvedValueOnce({data:{...profile,full_name:'TEST Later Name'},error:null});fireEvent.click(screen.getByRole('button',{name:'Xem và in thẻ đã lưu'}));await screen.findByRole('alert');expect(print).not.toHaveBeenCalled();expect(f.club).not.toHaveBeenCalled();}finally{print.mockRestore();}
 });
 it('dispatches print only after explicit action and two current server checks',async()=>{
  vi.stubGlobal('requestAnimationFrame',(fn:(time:number)=>void)=>window.setTimeout(()=>fn(0),0));const print=vi.spyOn(window,'print').mockImplementation(()=>{});
  try{render(view());fill();await waitFor(()=>expect(onCreated).toHaveBeenCalled());fireEvent.click(screen.getByRole('button',{name:'Xem và in thẻ đã lưu'}));await waitFor(()=>expect(print).toHaveBeenCalledTimes(1));expect(f.rpc.mock.calls.filter(c=>c[0]==='get_reception_member_profile_v1')).toHaveLength(3);expect(f.rpc.mock.calls.filter(c=>c[0]==='create_reception_member_v1')).toHaveLength(1);}finally{print.mockRestore();}
 });
 it('blocks print when current permission is denied and retains the saved member',async()=>{
  const print=vi.spyOn(window,'print').mockImplementation(()=>{});try{render(view());fill();await waitFor(()=>expect(onCreated).toHaveBeenCalled());f.rpc.mockResolvedValueOnce({data:null,error:{code:'42501'}});fireEvent.click(screen.getByRole('button',{name:'Xem và in thẻ đã lưu'}));await waitFor(()=>expect(onUnavailable).toHaveBeenCalled());expect(print).not.toHaveBeenCalled();expect(f.rpc.mock.calls.filter(c=>c[0]==='create_reception_member_v1')).toHaveLength(1);}finally{print.mockRestore();}
 });
 it('reopens a settled creation after remount with an opaque reference and no second create',async()=>{
  let saved:unknown;const handler=f.rpc.getMockImplementation()!;f.rpc.mockImplementation(async(name,args)=>{if(name==='get_reception_member_creation_v1')return {data:saved,error:null};const r=await handler(name,args);if(name==='create_reception_member_v1')saved=r.data;return r;});
  const first=render(view());fill();await waitFor(()=>expect(onCreated).toHaveBeenCalled());first.unmount();onCreated.mockReset();render(view());
  fireEvent.click(screen.getByRole('button',{name:'Tạo hồ sơ khách mới'}));fireEvent.click(await screen.findByRole('button',{name:'Mở hồ sơ vừa tạo'}));await waitFor(()=>expect(onCreated).toHaveBeenCalledWith(profile));
  expect(f.rpc.mock.calls.filter(c=>c[0]==='create_reception_member_v1')).toHaveLength(1);expect(localStorage.getItem(key)).toBeNull();
  const reference=Object.entries(localStorage).find(([k])=>k.includes('vinpoker-reception-created-reference-v1'));expect(reference).toBeTruthy();expect(reference![1]).not.toContain(profile.cccd);expect(reference![1]).not.toContain(profile.full_name);
 });
 it('retains a settled reference when its server receipt is unavailable without creating again',async()=>{
  const requestId=crypto.randomUUID(),refKey=JSON.stringify(['vinpoker-reception-created-reference-v1','http://127.0.0.1:54321','reception-a','club-a']),value=JSON.stringify({actor:'reception-a',club:'club-a',backend:'http://127.0.0.1:54321',requestId});localStorage.setItem(refKey,value);f.rpc.mockResolvedValue({data:null,error:null});
  render(view());fireEvent.click(screen.getByRole('button',{name:'Tạo hồ sơ khách mới'}));fireEvent.click(await screen.findByRole('button',{name:'Mở hồ sơ vừa tạo'}));await screen.findByRole('alert');expect(localStorage.getItem(refKey)).toBe(value);expect(f.rpc.mock.calls.map(c=>c[0])).toEqual(['get_reception_member_creation_v1']);
 });
 it('rejects a different actor receipt when reopening a settled reference',async()=>{
  const requestId=crypto.randomUUID(),refKey=JSON.stringify(['vinpoker-reception-created-reference-v1','http://127.0.0.1:54321','reception-a','club-a']);localStorage.setItem(refKey,JSON.stringify({actor:'reception-a',club:'club-a',backend:'http://127.0.0.1:54321',requestId}));f.rpc.mockResolvedValue({data:{...receipt({p_request_id:requestId,p_reason:'TEST'}),actor_id:'other-actor'},error:null});
  render(view());fireEvent.click(screen.getByRole('button',{name:'Tạo hồ sơ khách mới'}));fireEvent.click(await screen.findByRole('button',{name:'Mở hồ sơ vừa tạo'}));await screen.findByRole('alert');expect(onCreated).not.toHaveBeenCalled();expect(f.rpc).toHaveBeenCalledTimes(1);
 });
});
