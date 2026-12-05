import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {beforeEach,describe,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({rpc:vi.fn(),actor:'reception-a',locked:false}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:f.actor},session:{access_token:f.actor},loading:false})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:(name:string,args:unknown)=>{const q={setHeader:()=>q,abortSignal:()=>q,then:(r:(v:unknown)=>unknown,j:(e:unknown)=>unknown)=>f.rpc(name,args).then(r,j)};return q;}}}));
import ReceptionProfilePanel from './ReceptionProfilePanel';
const profile={club_id:'club-a',member_id:'member-a',full_name:'TEST Original',phone:'0900000000',cccd:'012345678901',member_card_id:'CARD-TEST',player_user_id:null,version:'a'.repeat(32)};
const key=JSON.stringify(['vinpoker-reception-profile-v1','reception-a','club-a','member-a']);
const onSaved=vi.fn(),onUnavailable=vi.fn();
const view=(memberId='member-a')=><ReceptionProfilePanel clubId="club-a" memberId={memberId} onCurrent={onSaved} onUnavailable={onUnavailable}/>;
async function open(){fireEvent.click(screen.getByRole('button',{name:'Hồ sơ khách'}));await screen.findByDisplayValue('TEST Original');}
function edit(){fireEvent.change(screen.getByLabelText('Họ tên khách'),{target:{value:'TEST Updated'}});fireEvent.change(screen.getByLabelText('Lý do thay đổi'),{target:{value:'TEST corrected details'}});fireEvent.click(screen.getByRole('button',{name:'Lưu hồ sơ'}));}
beforeEach(()=>{
 localStorage.clear();f.actor='reception-a';f.locked=false;f.rpc.mockReset();onSaved.mockReset();onUnavailable.mockReset();
 Object.defineProperty(navigator,'locks',{configurable:true,value:{request:async(_k:string,_o:unknown,fn:(lock:unknown)=>unknown)=>fn(f.locked?null:{})}});
 f.rpc.mockImplementation(async(name:string,args:Record<string,unknown>)=>({data:name==='get_reception_member_profile_v1'?profile:name==='list_reception_profile_history_v1'?{club_id:'club-a',member_id:'member-a',events:[],has_more:false,next_cursor:null}:{id:crypto.randomUUID(),club_id:'club-a',member_id:'member-a',actor_id:f.actor,request_id:args.p_request_id,reason:args.p_reason,before:profile,after:{...profile,full_name:args.p_full_name,version:'b'.repeat(32)}},error:null}));
});
describe('reception profile editor journal and scoped history',()=>{
 it('reads the current server profile and saves a durable version-bound intent before write',async()=>{
  const handler=f.rpc.getMockImplementation()!;f.rpc.mockImplementation(async(name,args)=>{
   if(name==='update_reception_member_profile_v1'){expect(JSON.parse(localStorage.getItem(key)!).args).toEqual(args);expect(args.p_expected_version).toBe(profile.version);}
   return handler(name,args);
  });render(view());await open();onSaved.mockReset();edit();await waitFor(()=>expect(onSaved).toHaveBeenCalled());expect(localStorage.getItem(key)).toBeNull();
 });
 it('keeps the original request when a response is lost and receipt recovery returns null',async()=>{
  const handler=f.rpc.getMockImplementation()!;f.rpc.mockImplementation((name,args)=>name==='update_reception_member_profile_v1'?Promise.reject(Error('lost')):name==='get_reception_profile_request_v1'?Promise.resolve({data:null,error:null}):handler(name,args));
  render(view());await open();edit();await screen.findByText('Có yêu cầu sửa hồ sơ chưa xác nhận kết quả.');const saved=localStorage.getItem(key);
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Kiểm tra kết quả'})));expect(localStorage.getItem(key)).toBe(saved);expect(f.rpc.mock.calls.filter(c=>c[0]==='update_reception_member_profile_v1')).toHaveLength(1);
 });
 it('does not write when another tab holds the journal lock',async()=>{
  f.locked=true;render(view());await open();edit();await screen.findByRole('alert');expect(f.rpc.mock.calls.some(c=>c[0]==='update_reception_member_profile_v1')).toBe(false);
 });
 it('evicts sensitive customer data on a current permission denial',async()=>{
  render(view());await open();f.rpc.mockResolvedValueOnce({data:null,error:{code:'42501'}});fireEvent.click(screen.getByRole('button',{name:'Tải lại hồ sơ'}));
  await waitFor(()=>expect(onUnavailable).toHaveBeenCalled());expect(screen.queryByDisplayValue('012345678901')).toBeNull();
 });
 it('rejects a history page from another member instead of showing unrelated CCCD',async()=>{
  const handler=f.rpc.getMockImplementation()!;f.rpc.mockImplementation((name,args)=>name==='list_reception_profile_history_v1'?Promise.resolve({data:{club_id:'club-a',member_id:'other',events:[],has_more:false,next_cursor:null},error:null}):handler(name,args));
  render(view());fireEvent.click(screen.getByRole('button',{name:'Hồ sơ khách'}));await screen.findByRole('alert');expect(screen.queryByDisplayValue('012345678901')).toBeNull();
 });
 it('leaves no mutation when local durable storage is unavailable',async()=>{
  render(view());await open();const spy=vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw Error('quota');});try{edit();await screen.findByRole('alert');expect(f.rpc.mock.calls.some(c=>c[0]==='update_reception_member_profile_v1')).toBe(false);}finally{spy.mockRestore();}
 });
 it('reloads current data after a stale edit without automatically resubmitting',async()=>{
  const handler=f.rpc.getMockImplementation()!;let changed=false;
  f.rpc.mockImplementation((name,args)=>{if(name==='update_reception_member_profile_v1'){changed=true;return Promise.resolve({data:null,error:{code:'PT409'}});}if(changed&&name==='get_reception_member_profile_v1')return Promise.resolve({data:{...profile,full_name:'TEST External',version:'c'.repeat(32)},error:null});return handler(name,args);});
  render(view());await open();onSaved.mockReset();edit();await screen.findByDisplayValue('TEST External');expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({full_name:'TEST External'}));expect(localStorage.getItem(key)).toBeNull();expect(f.rpc.mock.calls.filter(c=>c[0]==='update_reception_member_profile_v1')).toHaveLength(1);
 });
 it('keeps the journal if the returned receipt has a different actor',async()=>{
  const handler=f.rpc.getMockImplementation()!;f.rpc.mockImplementation(async(name,args)=>{const result=await handler(name,args);return name==='update_reception_member_profile_v1'?{...result,data:{...result.data,actor_id:'other-actor'}}:result;});
  render(view());await open();edit();await screen.findByText('Có yêu cầu sửa hồ sơ chưa xác nhận kết quả.');expect(localStorage.getItem(key)).not.toBeNull();
 });
 it('uses receipt recovery only as confirmation and displays the latest server profile',async()=>{
  const request=crypto.randomUUID(),intent={actor:'reception-a',club:'club-a',member:'member-a',args:{p_club_id:'club-a',p_member_id:'member-a',p_request_id:request,p_expected_version:profile.version,p_full_name:'TEST Updated',p_phone:profile.phone,p_cccd:profile.cccd,p_reason:'TEST correction'}};
  localStorage.setItem(key,JSON.stringify(intent));const handler=f.rpc.getMockImplementation()!;
  f.rpc.mockImplementation((name,args)=>name==='get_reception_member_profile_v1'?Promise.resolve({data:{...profile,full_name:'TEST Latest',version:'c'.repeat(32)},error:null}):name==='get_reception_profile_request_v1'?Promise.resolve({data:{id:crypto.randomUUID(),club_id:'club-a',member_id:'member-a',actor_id:'reception-a',request_id:request,reason:'TEST correction',before:profile,after:{...profile,full_name:'TEST Updated',version:'b'.repeat(32)}},error:null}):handler(name,args));
  render(view());fireEvent.click(screen.getByRole('button',{name:'Hồ sơ khách'}));await screen.findByDisplayValue('TEST Latest');fireEvent.click(screen.getByRole('button',{name:'Kiểm tra kết quả'}));await waitFor(()=>expect(localStorage.getItem(key)).toBeNull());expect(screen.getByDisplayValue('TEST Latest')).toBeTruthy();expect(f.rpc.mock.calls.some(c=>c[0]==='update_reception_member_profile_v1')).toBe(false);
 });
 it('discards a late profile read after switching to another member',async()=>{
  let finish!:(v:unknown)=>void;f.rpc.mockImplementationOnce(()=>new Promise(r=>finish=r));const component=render(view());fireEvent.click(screen.getByRole('button',{name:'Hồ sơ khách'}));await waitFor(()=>expect(f.rpc).toHaveBeenCalledTimes(1));component.rerender(view('member-b'));
  await act(async()=>finish({data:profile,error:null}));expect(screen.queryByDisplayValue('012345678901')).toBeNull();expect(onSaved).not.toHaveBeenCalled();
 });
});
