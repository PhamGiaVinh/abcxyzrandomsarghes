// @vitest-environment jsdom
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {MediaClubSchedules} from './MediaClubSchedules';
const mocks=vi.hoisted(()=>({upload:vi.fn(),insert:vi.fn(),update:vi.fn(),success:vi.fn(),error:vi.fn(),warning:vi.fn(),compress:vi.fn(),user:{id:'ee920000-0000-4000-8000-000000000001'},session:{access_token:'test-media-session-a'}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:mocks.user,session:mocks.session})}));
vi.mock('@/lib/featureFlags',()=>({FEATURES:{clubSeriesSchedule:true}}));
vi.mock('@/lib/compressImage',()=>({compressImage:mocks.compress}));
vi.mock('sonner',()=>({toast:{success:mocks.success,error:mocks.error,warning:mocks.warning}}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{
 storage:{from:()=>({upload:mocks.upload,getPublicUrl:(path:string)=>({data:{publicUrl:`https://example.test/${path}`}})})},
 from:(table:string)=>table==='clubs'?{update:mocks.update,select:()=>({eq:()=>({order:async()=>({data:[{id:'club-test',name:'Upload TEST',region:'TEST',daily_schedule_image_url:null,weekly_schedule_image_url:null}],error:null})})})}:{select:()=>({in:()=>({order:async()=>({data:[],error:null})})}),insert:mocks.insert},
}}));
afterEach(cleanup);
beforeEach(()=>{vi.clearAllMocks();sessionStorage.clear();mocks.user={id:'ee920000-0000-4000-8000-000000000001'};mocks.session={access_token:'test-media-session-a'};mocks.compress.mockReset().mockImplementation(async(file:File)=>file);mocks.upload.mockResolvedValue({error:null});mocks.insert.mockResolvedValue({error:null});mocks.update.mockReturnValue({eq:async()=>({error:null})});});
async function uploadTwo(){
 render(<MediaClubSchedules/>);
 const label=(await screen.findByText('Tải nhiều ảnh')).closest('label');
 const input=label?.querySelector('input');expect(input).toBeTruthy();
 fireEvent.change(input!,{target:{files:[new File(['a'],'a.jpg',{type:'image/jpeg'}),new File(['b'],'b.jpg',{type:'image/jpeg'})]}});
 await waitFor(()=>expect(screen.getByText('Tải nhiều ảnh').closest('label')?.querySelector('input')).not.toBeDisabled());
}
describe('series upload result matches actual publication',()=>{
 it('never reports success when every storage upload fails',async()=>{
  mocks.upload.mockResolvedValue({error:{message:'storage unavailable'}});await uploadTwo();
  expect(mocks.insert).not.toHaveBeenCalled();expect(mocks.success).not.toHaveBeenCalled();expect(mocks.error).toHaveBeenCalled();
 });
 it('never reports success when every database insert fails',async()=>{
  mocks.insert.mockResolvedValue({error:{message:'publication denied'}});await uploadTwo();
  expect(mocks.insert).toHaveBeenCalledTimes(2);expect(mocks.success).not.toHaveBeenCalled();expect(mocks.error).toHaveBeenCalled();
 });
 it('reports partial publication rather than full success',async()=>{
  mocks.insert.mockResolvedValueOnce({error:null}).mockResolvedValueOnce({error:{message:'publication denied'}});await uploadTwo();
  expect(mocks.success).not.toHaveBeenCalled();expect(mocks.warning).toHaveBeenCalled();
 });
 it('reports success only when both publications succeeded',async()=>{
  await uploadTwo();expect(mocks.insert).toHaveBeenCalledTimes(2);expect(mocks.success).toHaveBeenCalledOnce();expect(mocks.warning).not.toHaveBeenCalled();
 });
 it('contains rejected publication as unknown without retry or false success',async()=>{
  mocks.insert.mockRejectedValueOnce(new TypeError('Failed to fetch'));await uploadTwo();
  expect(mocks.insert).toHaveBeenCalledTimes(1);expect(mocks.upload).toHaveBeenCalledTimes(1);
  expect(mocks.success).not.toHaveBeenCalled();expect(mocks.error).toHaveBeenCalled();
 });
});


describe('media upload retires the old caller before any next write',()=>{
 it.each(['actor','session','unmount'] as const)('does not upload after compression returns to a retired %s',async change=>{
  let finish!: (file:File)=>void;
  mocks.compress.mockReturnValueOnce(new Promise<File>(resolve=>{finish=resolve;}));
  const mounted=render(<MediaClubSchedules/>);
  const input=(await screen.findByText('Tải nhiều ảnh')).closest('label')!.querySelector('input')!;
  const file=new File(['a'],'a.jpg',{type:'image/jpeg'});
  fireEvent.change(input,{target:{files:[file]}});
  await waitFor(()=>expect(mocks.compress).toHaveBeenCalledOnce());
  if(change==='actor')mocks.user={id:'ee920000-0000-4000-8000-000000000002'};
  if(change==='session')mocks.session={access_token:'test-media-session-b'};
  if(change==='unmount')mounted.unmount();else mounted.rerender(<MediaClubSchedules/>);
  await act(async()=>{finish(file);});
  expect(mocks.upload).not.toHaveBeenCalled();
  expect(mocks.insert).not.toHaveBeenCalled();
  expect(mocks.success).not.toHaveBeenCalled();
 });
 it.each(['actor','session','unmount'] as const)('does not publish an old upload under a retired %s',async change=>{
  let finish!: (reply:{error:null})=>void;
  mocks.upload.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));
  const mounted=render(<MediaClubSchedules/>);
  const input=(await screen.findByText('Tải nhiều ảnh')).closest('label')!.querySelector('input')!;
  fireEvent.change(input,{target:{files:[new File(['a'],'a.jpg',{type:'image/jpeg'}),new File(['b'],'b.jpg',{type:'image/jpeg'})]}});
  await waitFor(()=>expect(mocks.upload).toHaveBeenCalledOnce());
  if(change==='actor')mocks.user={id:'ee920000-0000-4000-8000-000000000002'};
  if(change==='session')mocks.session={access_token:'test-media-session-b'};
  if(change==='unmount')mounted.unmount();else mounted.rerender(<MediaClubSchedules/>);
  await act(async()=>{finish({error:null});});
  expect(mocks.insert).not.toHaveBeenCalled();
  expect(mocks.upload).toHaveBeenCalledTimes(1);
  expect(mocks.success).not.toHaveBeenCalled();
 });
});


describe('media caller retirement after an already dispatched write',()=>{
 it.each(['actor','session','unmount'] as const)('does not start the next file after a publication returns to a retired %s',async change=>{
  let finish!: (reply:{error:null})=>void;
  mocks.insert.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));
  const mounted=render(<MediaClubSchedules/>);
  const input=(await screen.findByText('Tải nhiều ảnh')).closest('label')!.querySelector('input')!;
  fireEvent.change(input,{target:{files:[new File(['a'],'a.jpg',{type:'image/jpeg'}),new File(['b'],'b.jpg',{type:'image/jpeg'})]}});
  await waitFor(()=>expect(mocks.insert).toHaveBeenCalledOnce());
  if(change==='actor')mocks.user={id:'ee920000-0000-4000-8000-000000000002'};
  if(change==='session')mocks.session={access_token:'test-media-session-b'};
  if(change==='unmount')mounted.unmount();else mounted.rerender(<MediaClubSchedules/>);
  await act(async()=>{finish({error:null});});
  expect(mocks.upload).toHaveBeenCalledTimes(1);
  expect(mocks.insert).toHaveBeenCalledTimes(1);
  expect(mocks.success).not.toHaveBeenCalled();
 });
 it.each([
  ['daily','actor'],['daily','session'],['daily','unmount'],
  ['weekly','actor'],['weekly','session'],['weekly','unmount'],
 ] as const)('does not publish a %s schedule upload under a retired %s',async(kind,change)=>{
  let finish!: (reply:{error:null})=>void;
  mocks.upload.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));
  const mounted=render(<MediaClubSchedules/>);
  const label=await screen.findByText(kind==='daily'?'Lịch hàng ngày':'Lịch hàng tuần');
  const input=label.parentElement!.querySelector('input')!;
  fireEvent.change(input,{target:{files:[new File(['a'],'a.jpg',{type:'image/jpeg'})]}});
  await waitFor(()=>expect(mocks.upload).toHaveBeenCalledOnce());
  if(change==='actor')mocks.user={id:'ee920000-0000-4000-8000-000000000002'};
  if(change==='session')mocks.session={access_token:'test-media-session-b'};
  if(change==='unmount')mounted.unmount();else mounted.rerender(<MediaClubSchedules/>);
  await act(async()=>{finish({error:null});});
  expect(mocks.update).not.toHaveBeenCalled();
  expect(mocks.upload).toHaveBeenCalledTimes(1);
  expect(mocks.success).not.toHaveBeenCalled();
 });
});
