import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {beforeEach,describe,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({rpc:vi.fn(),staff:vi.fn(),select:vi.fn(),actor:'owner-a',locked:false}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:f.actor},session:{access_token:f.actor},loading:false})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{
 rpc:(name:string,args:unknown)=>{const q={setHeader:()=>q,abortSignal:()=>q,then:(r:(v:unknown)=>unknown,j:(e:unknown)=>unknown)=>f.rpc(name,args).then(r,j)};return q;},
 from:()=>{const q={select:(columns:string)=>{f.select(columns);return q;},eq:()=>q,is:()=>q,not:()=>q,order:()=>q,limit:()=>q,then:(r:(v:unknown)=>unknown)=>f.staff().then(r)};return q;}
}}));
import ReceptionStaffPanel from './ReceptionStaffPanel';
const target='00000000-0000-4000-8000-000000000001';
const member={club_id:'club-a',user_id:target,enabled:true,revision:1,updated_at:'2026-12-06',display_name:'TEST Staff',avatar_url:null};
const journal=JSON.stringify(['vinpoker-reception-staff-v1','owner-a','club-a']);
async function open(){fireEvent.click(screen.getByRole('button',{name:'Phân công Lễ tân'}));await screen.findByText('TEST Staff');}
beforeEach(()=>{
 localStorage.clear();f.actor='owner-a';f.locked=false;f.rpc.mockReset();f.select.mockReset();f.staff.mockResolvedValue({data:[],error:null});
 Object.defineProperty(navigator,'locks',{configurable:true,value:{request:async(_key:string,_opts:unknown,callback:(lock:unknown)=>unknown)=>callback(f.locked?null:{})}});
 f.rpc.mockImplementation(async(name:string,args:Record<string,unknown>)=>{
  if(name==='list_club_reception_staff_v1')return {data:[member],error:null};
  return {data:{...member,enabled:args.p_enabled,revision:2,actor_id:f.actor,request_id:args.p_request_id},error:null};
 });
});
describe('owner reception staff request journal',()=>{
 it('writes the journal before sending the exact current revision and reloads current roster',async()=>{
  f.rpc.mockImplementation(async(name:string,args:Record<string,unknown>)=>{
   if(name==='list_club_reception_staff_v1')return {data:[member],error:null};
   const saved=JSON.parse(localStorage.getItem(journal)!);expect(saved.args).toEqual(args);expect(args.p_expected_revision).toBe(1);
   return {data:{...member,enabled:false,revision:2,actor_id:'owner-a',request_id:args.p_request_id},error:null};
  });
  render(<ReceptionStaffPanel clubId="club-a"/>);await open();fireEvent.click(screen.getByRole('button',{name:'Thu hồi quyền'}));
  await waitFor(()=>expect(f.rpc.mock.calls.filter(c=>c[0]==='list_club_reception_staff_v1')).toHaveLength(2));expect(localStorage.getItem(journal)).toBeNull();
 });
 it('keeps the same request after a lost response and GET-only null recovery',async()=>{
  f.rpc.mockImplementation(async(name:string)=>name==='list_club_reception_staff_v1'?{data:[member],error:null}:name==='get_reception_staff_request_v1'?{data:null,error:null}:Promise.reject(Error('lost')));
  render(<ReceptionStaffPanel clubId="club-a"/>);await open();fireEvent.click(screen.getByRole('button',{name:'Thu hồi quyền'}));await screen.findByText('Có yêu cầu chưa xác nhận kết quả.');
  const saved=localStorage.getItem(journal);await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Kiểm tra kết quả'})));
  expect(localStorage.getItem(journal)).toBe(saved);expect(f.rpc.mock.calls.filter(c=>c[0]==='set_club_reception_staff_v1')).toHaveLength(1);
 });
 it('does not re-grant when recovery returns an old grant receipt but current roster is revoked',async()=>{
  const intent={actor:'owner-a',club:'club-a',args:{p_club_id:'club-a',p_user_id:target,p_request_id:crypto.randomUUID(),p_enabled:true,p_expected_revision:0}};
  localStorage.setItem(journal,JSON.stringify(intent));f.rpc.mockImplementation(async(name:string)=>({data:name==='list_club_reception_staff_v1'?[{...member,enabled:false,revision:2}]:{...member,actor_id:'owner-a',request_id:intent.args.p_request_id},error:null}));
  render(<ReceptionStaffPanel clubId="club-a"/>);await open();fireEvent.click(screen.getByRole('button',{name:'Kiểm tra kết quả'}));
  await waitFor(()=>expect(localStorage.getItem(journal)).toBeNull());expect(f.rpc.mock.calls.some(c=>c[0]==='set_club_reception_staff_v1')).toBe(false);expect(screen.getByText('Đã thu hồi')).toBeTruthy();
 });
 it('does not write when another tab owns the journal lock',async()=>{
  f.locked=true;render(<ReceptionStaffPanel clubId="club-a"/>);await open();fireEvent.click(screen.getByRole('button',{name:'Thu hồi quyền'}));
  await screen.findByRole('alert');expect(f.rpc.mock.calls.some(c=>c[0]==='set_club_reception_staff_v1')).toBe(false);
 });
 it('clears visible roster when current server authority is denied',async()=>{
  render(<ReceptionStaffPanel clubId="club-a"/>);await open();f.rpc.mockResolvedValueOnce({data:null,error:{code:'42501'}});
  fireEvent.click(screen.getByRole('button',{name:'Tải lại phân công'}));await screen.findByRole('alert');expect(screen.queryByText('TEST Staff')).toBeNull();
 });
 it('assigns a linked staff candidate at revision zero without reading salary fields',async()=>{
  const next='00000000-0000-4000-8000-000000000002';
  f.staff.mockResolvedValue({data:[{id:'staff-2',club_id:'club-a',user_id:next,full_name:'New Staff'}],error:null});
  f.rpc.mockImplementation(async(name:string,args:Record<string,unknown>)=>({data:name==='list_club_reception_staff_v1'?[member]:{...member,user_id:next,enabled:true,revision:1,actor_id:'owner-a',request_id:args.p_request_id},error:null}));
  render(<ReceptionStaffPanel clubId="club-a"/>);await open();await screen.findByRole('option',{name:/New Staff/});
  expect(f.select).toHaveBeenCalledWith('id,club_id,user_id,full_name');
  fireEvent.change(screen.getByLabelText('Nhân viên đã liên kết tài khoản'),{target:{value:next}});fireEvent.click(screen.getByRole('button',{name:'Cấp quyền Lễ tân'}));
  await waitFor(()=>expect(f.rpc).toHaveBeenCalledWith('set_club_reception_staff_v1',expect.objectContaining({p_user_id:next,p_enabled:true,p_expected_revision:0})));
 });
 it('does not send a mutation if durable storage fails',async()=>{
  render(<ReceptionStaffPanel clubId="club-a"/>);await open();const spy=vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw Error('quota');});
  try{fireEvent.click(screen.getByRole('button',{name:'Thu hồi quyền'}));await screen.findByRole('alert');expect(f.rpc.mock.calls.some(c=>c[0]==='set_club_reception_staff_v1')).toBe(false);}finally{spy.mockRestore();}
 });
 it('keeps the request when the receipt belongs to another actor',async()=>{
  f.rpc.mockImplementation(async(name:string,args:Record<string,unknown>)=>({data:name==='list_club_reception_staff_v1'?[member]:{...member,enabled:false,revision:2,actor_id:'other-owner',request_id:args.p_request_id},error:null}));
  render(<ReceptionStaffPanel clubId="club-a"/>);await open();fireEvent.click(screen.getByRole('button',{name:'Thu hồi quyền'}));await screen.findByText('Có yêu cầu chưa xác nhận kết quả.');
  expect(localStorage.getItem(journal)).not.toBeNull();
 });
 it('handles a confirmed stale revision by refreshing instead of auto retrying',async()=>{
  f.rpc.mockImplementation(async(name:string)=>name==='list_club_reception_staff_v1'?{data:[{...member,revision:2}],error:null}:{data:null,error:{code:'PT409'}});
  render(<ReceptionStaffPanel clubId="club-a"/>);await open();fireEvent.click(screen.getByRole('button',{name:'Thu hồi quyền'}));await screen.findByText('Phân công đã thay đổi. Kiểm tra trạng thái mới trước khi thao tác lại.');
  expect(localStorage.getItem(journal)).toBeNull();expect(f.rpc.mock.calls.filter(c=>c[0]==='set_club_reception_staff_v1')).toHaveLength(1);
 });
});

it('reuses the exact shift after a lost reply and requires a matching receipt',async()=>{
 sessionStorage.clear();
 let attempts=0;
 f.rpc.mockImplementation(async(name,args)=>{
  if(name==='list_club_reception_staff_v1')return {data:[member],error:null};
  expect(name).toBe('send_reception_shift_notice_v1');
  attempts++;
  return {data:{actor_id:f.actor,club_id:args.p_club_id,recipient_id:attempts===1?'other':target,
   request_id:args.p_request_id,notification_id:target,shift_start:'2026-12-14T02:00:00Z',membership_revision:1,replayed:true},error:null};
 });
 const view=render(<ReceptionStaffPanel clubId="club-a"/>);await open();
 fireEvent.click(screen.getByText('Nhắc ca'));
 fireEvent.change(screen.getByLabelText('Bắt đầu ca (UTC+7)'),{target:{value:'2026-12-14T09:00'}});
 const send=screen.getByText('Gửi nhắc ca');fireEvent.click(send);fireEvent.click(send);
 await screen.findByText(/Chưa xác minh được thông báo/);expect(attempts).toBe(1);
 view.unmount();render(<ReceptionStaffPanel clubId="club-a"/>);await open();
 fireEvent.click(await screen.findByText('Thử lại cùng yêu cầu'));
 await screen.findByText(/Đã lưu vào hộp thư/);
 const calls=f.rpc.mock.calls.filter(c=>c[0]==='send_reception_shift_notice_v1');
 expect(calls).toHaveLength(2);expect(calls[1][1]).toEqual(calls[0][1]);
 expect(calls[0][1]).toMatchObject({p_club_id:'club-a',p_recipient_id:target,p_expected_revision:1,p_shift_start:'2026-12-14T09:00:00+07:00'});
});

it('does not offer a reminder for revoked staff',async()=>{
 sessionStorage.clear();
 f.rpc.mockResolvedValue({data:[{...member,enabled:false}],error:null});
 render(<ReceptionStaffPanel clubId="club-a"/>);await open();
 expect(screen.queryByText('Nhắc ca')).toBeNull();
});
it('releases a rejected shift without claiming success',async()=>{
 sessionStorage.clear();
 f.rpc.mockImplementation(async name=>name==='list_club_reception_staff_v1'?{data:[member]}:{error:{code:'PT409'}});
 render(<ReceptionStaffPanel clubId="club-a"/>);await open();fireEvent.click(screen.getByText('Nhắc ca'));
 fireEvent.change(screen.getByLabelText('Bắt đầu ca (UTC+7)'),{target:{value:'2026-12-14T09:00'}});
 fireEvent.click(screen.getByText('Gửi nhắc ca'));
 await screen.findByText(/Ca đã có thông báo/);
 expect(screen.queryByText(/Đã lưu vào hộp thư/)).toBeNull();expect(sessionStorage.length).toBe(0);
});
