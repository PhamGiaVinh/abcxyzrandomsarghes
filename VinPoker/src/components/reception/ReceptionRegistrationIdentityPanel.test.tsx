import {Blob as NodeBlob} from 'node:buffer';
import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {beforeEach,describe,expect,it,vi} from 'vitest';
import {identityKey,readIdentityJournal,type IdentityScope} from './registrationIdentityIntent';
const f=vi.hoisted(()=>({rpc:vi.fn(),upload:vi.fn(),download:vi.fn(),prepare:vi.fn(),actor:'00000000-0000-4000-8000-000000000001',session:{access_token:'test-token-a'},from:vi.fn()}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:f.actor},session:f.session,loading:false})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:f.rpc,storage:{from:f.from}}}));
vi.mock('@/components/players/ClubPlayerPortrait',()=>({preparePortrait:f.prepare}));
import Panel from './ReceptionRegistrationIdentityPanel';
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,club=id(2),intent=id(3),player=id(4),backend='https://identity.example.test';
const scope:IdentityScope={actor:id(1),club,intent,player,backend};
const props=()=>({clubId:club,intentId:intent,playerId:player,name:'TEST Guest',onUnavailable:vi.fn()});
let current:Record<string,unknown>,receipts:Map<string,Record<string,unknown>>,deny=false,loseAck=false;
const response=(data:unknown,error:unknown=null)=>{const p=Promise.resolve({data,error});return Object.assign(p,{setHeader:vi.fn(()=>p)});};
const packet=()=>({club_id:club,intent_id:intent,player_id:player,profile:{...current},events:[...receipts.values()].filter(r=>r.state==='saved').reverse(),has_more:false,next_cursor:null});
async function open(){fireEvent.click(screen.getByRole('button',{name:'Hồ sơ nhận diện'}));await waitFor(()=>expect(screen.getByLabelText('CCCD của yêu cầu')).not.toBeDisabled());}
async function details(){fireEvent.change(screen.getByLabelText('CCCD của yêu cầu'),{target:{value:'000000000077'}});fireEvent.change(screen.getByLabelText('Ghi chú nhận diện'),{target:{value:'TEST distinguish'}});fireEvent.change(screen.getByLabelText('Lý do cập nhật nhận diện'),{target:{value:'TEST reception'}});}
describe('registration private identity UI',()=>{
 beforeEach(()=>{
  vi.stubEnv('VITE_SUPABASE_URL',backend);vi.stubEnv('VITE_CLUB_PLAYER_PORTRAITS','true');localStorage.clear();f.actor=id(1);f.session={access_token:'test-token-a'};vi.clearAllMocks();deny=false;loseAck=false;receipts=new Map();
  current={club_id:club,intent_id:intent,player_id:player,revision:0,cccd:null,note:'',portrait_id:null,updated_by:null,updated_at:null};
  Object.defineProperty(navigator,'locks',{configurable:true,value:{request:async(_key:string,_opts:unknown,fn:(v:unknown)=>unknown)=>fn({})}});
  vi.stubGlobal('URL',URL);URL.createObjectURL=vi.fn(()=> 'blob:test-private');URL.revokeObjectURL=vi.fn();
  f.prepare.mockResolvedValue(new NodeBlob([Uint8Array.from([255,216,255,217])],{type:'image/jpeg'}));
  f.from.mockReturnValue({upload:f.upload,download:f.download});f.download.mockResolvedValue({data:new NodeBlob([Uint8Array.from([255,216,255,217])],{type:'image/jpeg'}),error:null});
  vi.stubGlobal('fetch',vi.fn(async(url,options)=>{const r=await f.download(url,options);return {ok:!r.error,status:r.error?.status??(r.error?403:200),blob:async()=>r.data};}));
  f.rpc.mockImplementation((name:string,args:Record<string,unknown>)=>{
   if(deny)return response(null,{code:'42501'});
   if(name==='get_reception_registration_identity_v1')return response(packet());
   if(name==='get_reception_registration_identity_request_v1')return response(receipts.get(args.p_request_id as string)??null);
   if(name==='cancel_reception_registration_identity_v1'){const r=receipts.get(args.p_request_id as string)!;if(r.state==='prepared'){r.state='cancelled';r.cancelled_at='2026-12-09T00:01:00Z';r.can_retry=false;}return response(r);}
   if(name==='save_reception_registration_identity_v1'){
    const key=args.p_request_id as string;if(receipts.has(key))return response(receipts.get(key));
    const before={...current},payload={club_id:club,intent_id:intent,player_id:player,request_id:key,expected_revision:args.p_expected_revision,cccd:args.p_cccd,note:args.p_note,reason:args.p_reason,portrait:args.p_portrait};
    let r:Record<string,unknown>={actor_id:id(1),request_id:key,club_id:club,intent_id:intent,player_id:player,payload};
    if(args.p_portrait)r={...r,state:'prepared',portrait_id:key,expires_at:'2099-12-09T00:30:00Z',cancelled_at:null,can_retry:true};
    else{current={...current,revision:Number(current.revision)+1,cccd:args.p_cccd,note:args.p_note,updated_by:id(1),updated_at:'2026-12-09T00:00:00Z'};r={...r,state:'saved',id:crypto.randomUUID(),before,after:{...current},created_at:current.updated_at};}
    receipts.set(key,r);return loseAck?response(null,{code:'NETWORK'}):response(r);
   }throw Error('unexpected RPC '+name);
  });
  f.upload.mockResolvedValue({data:null,error:{code:'NETWORK'}});
 });
 it.each([true,false])('rechecks a revision conflict without replaying the change (newer=%s)',async newer=>{
  const original=f.rpc.getMockImplementation()!;
  f.rpc.mockImplementation((name,args)=>{
   if(name==='save_reception_registration_identity_v1'){
    if(newer)current={...current,revision:1,cccd:'000000000088',updated_by:id(8),updated_at:'2026-12-09T00:02:00Z'};
    return response(null,{code:'PT409',message:'registration_identity_revision_changed'});
   }
   return original(name,args);
  });
  const view=render(<Panel {...props()}/>);await open();await details();
  fireEvent.click(screen.getByRole('button',{name:'Lưu nhận diện'}));
  await waitFor(()=>expect(f.rpc.mock.calls.some(c=>c[0]==='get_reception_registration_identity_request_v1')).toBe(true));
  if(newer){
   await screen.findByText(/Hồ sơ đã thay đổi/);
   expect(screen.getByLabelText('CCCD của yêu cầu')).toHaveValue('000000000088');
   expect(screen.getByLabelText('Lý do cập nhật nhận diện')).toHaveValue('');
   expect(readIdentityJournal(localStorage,scope)?.state).toBe('superseded');
   expect(localStorage.getItem(identityKey(scope))).not.toContain('000000000077');
  }else{
   expect(readIdentityJournal(localStorage,scope)?.state).toBe('pending');
   expect(screen.queryByLabelText('CCCD của yêu cầu')).not.toBeInTheDocument();
   view.unmount();current={...current,revision:1,cccd:'000000000088',updated_by:id(8),updated_at:'2026-12-09T00:02:00Z'};
   render(<Panel {...props()}/>);await open();
   expect(screen.getByLabelText('CCCD của yêu cầu')).toHaveValue('000000000088');
  }
  expect(f.rpc.mock.calls.filter(c=>c[0]==='save_reception_registration_identity_v1')).toHaveLength(1);
 });
 it('is lazy and submits exact original-intent details once with a durable command before transport',async()=>{
  const original=f.rpc.getMockImplementation()!;f.rpc.mockImplementation((name,args)=>{if(name==='save_reception_registration_identity_v1'){const j=readIdentityJournal(localStorage,scope);expect(j?.state).toBe('pending');expect(j?.intent.id).toBe(args.p_request_id);}return original(name,args);});
  render(<Panel {...props()}/>);expect(f.rpc).not.toHaveBeenCalled();await open();await details();
  fireEvent.click(screen.getByRole('button',{name:'Lưu nhận diện'}));await screen.findByText('Đã xác nhận hồ sơ được lưu.');
  expect(f.rpc.mock.calls.filter(c=>c[0]==='save_reception_registration_identity_v1')).toHaveLength(1);expect(readIdentityJournal(localStorage,scope)?.state).toBe('saved');expect(f.upload).not.toHaveBeenCalled();
 });
 it('recovers a committed lost ACK after remount with read only and clears sensitive payload',async()=>{
  loseAck=true;const view=render(<Panel {...props()}/>);await open();await details();fireEvent.click(screen.getByRole('button',{name:'Lưu nhận diện'}));await screen.findByRole('button',{name:'Xác nhận lần lưu'});view.unmount();
  render(<Panel {...props()}/>);await open();await screen.findByText('Đã xác nhận hồ sơ được lưu.');expect(f.rpc.mock.calls.filter(c=>c[0]==='save_reception_registration_identity_v1')).toHaveLength(1);expect(localStorage.getItem(identityKey(scope))).not.toContain('TEST distinguish');
 });
 it('never writes when durable storage is unavailable',async()=>{
  render(<Panel {...props()}/>);await open();await details();const spy=vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw Error('blocked');});fireEvent.click(screen.getByRole('button',{name:'Lưu nhận diện'}));await screen.findByRole('alert');expect(f.rpc.mock.calls.some(c=>c[0]==='save_reception_registration_identity_v1')).toBe(false);spy.mockRestore();
 });
 it('retains unknown photo payload, pins captured token, and cancels only its exact request',async()=>{
  render(<Panel {...props()}/>);await open();await details();fireEvent.change(screen.getByLabelText('Chọn ảnh nhận diện'),{target:{files:[new File(['x'],'p.png',{type:'image/png'})]}});await screen.findByAltText('Ảnh nhận diện xem trước');fireEvent.click(screen.getByRole('checkbox'));fireEvent.click(screen.getByRole('button',{name:'Lưu nhận diện'}));await screen.findByRole('button',{name:'Hủy ảnh đang chờ'});
  const j=readIdentityJournal(localStorage,scope)!;expect(j.state).toBe('pending');expect(f.from).toHaveBeenCalledWith('reception-registration-identities');expect(f.upload.mock.calls[0][0]).toBe(j.intent.id+'.jpg');expect(f.upload.mock.calls[0][2].headers.Authorization).toBe('Bearer test-token-a');
  fireEvent.click(screen.getByRole('button',{name:'Hủy ảnh đang chờ'}));await screen.findByText('Đã xác nhận hủy ảnh đang chờ.');expect(readIdentityJournal(localStorage,scope)?.state).toBe('cancelled');expect(localStorage.getItem(identityKey(scope))).not.toContain('/9j/');expect(current.revision).toBe(0);
 });
 it('drops a pending capture on denied retry and allows only exact cancellation after reauthorization',async()=>{
  const view=render(<Panel {...props()}/>);await open();await details();
  fireEvent.change(screen.getByLabelText('Chọn ảnh nhận diện'),{target:{files:[new File(['x'],'p.png',{type:'image/png'})]}});
  await screen.findByAltText('Ảnh nhận diện xem trước');fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button',{name:'Lưu nhận diện'}));
  const retry=await screen.findByRole('button',{name:'Gửi lại đúng yêu cầu'});
  await waitFor(()=>expect(retry).toBeEnabled());
  const key=identityKey(scope),requestId=readIdentityJournal(localStorage,scope)!.intent.id;
  deny=true;fireEvent.click(retry);await screen.findByRole('alert');
  expect(readIdentityJournal(localStorage,scope)).toEqual({state:'redacted',intent:{...scope,id:requestId}});
  expect(localStorage.getItem(key)).not.toContain('000000000077');
  expect(screen.queryByRole('img')).toBeNull();
  view.unmount();deny=false;render(<Panel {...props()}/>);
  fireEvent.click(screen.getByRole('button',{name:'Hồ sơ nhận diện'}));
  const cancel=await screen.findByRole('button',{name:'Hủy ảnh đang chờ'});
  await waitFor(()=>expect(cancel).toBeEnabled());
  expect(screen.queryByRole('button',{name:'Gửi lại đúng yêu cầu'})).toBeNull();
  fireEvent.click(cancel);await screen.findByText('Đã xác nhận hủy ảnh đang chờ.');
  expect(readIdentityJournal(localStorage,scope)?.state).toBe('cancelled');
  expect(f.upload).toHaveBeenCalledTimes(1);
 });
 it('revokes authenticated blob URLs and clears private fields immediately after authority denial',async()=>{
  current={...current,revision:1,cccd:'000000000077',note:'TEST private',portrait_id:id(9),updated_by:id(1),updated_at:'2026-12-09T00:00:00Z'};const p=props();render(<Panel {...p}/>);await open();await screen.findByAltText('Ảnh nhận diện TEST Guest');expect(f.download.mock.calls[0][0]).toBe(backend+'/storage/v1/object/authenticated/reception-registration-identities/'+id(9)+'.jpg');expect(f.download.mock.calls[0][1]).toMatchObject({headers:{Authorization:'Bearer test-token-a'},cache:'no-store'});
  deny=true;fireEvent.click(screen.getByRole('button',{name:'Tải lại hồ sơ nhận diện'}));await screen.findByRole('alert');expect(screen.queryByRole('img')).toBeNull();expect(screen.queryByDisplayValue('000000000077')).toBeNull();expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-private');expect(p.onUnavailable).toHaveBeenCalledTimes(1);
 });
 it('ignores a late private download after unmount and never creates a URL for it',async()=>{
  current={...current,revision:1,portrait_id:id(9),updated_by:id(1),updated_at:'2026-12-09T00:00:00Z'};let resolve!:(v:unknown)=>void;f.download.mockImplementation(()=>new Promise(r=>resolve=r));const view=render(<Panel {...props()}/>);fireEvent.click(screen.getByRole('button',{name:'Hồ sơ nhận diện'}));await waitFor(()=>expect(f.download).toHaveBeenCalledTimes(1));view.unmount();await act(async()=>resolve({data:new NodeBlob(['jpeg'],{type:'image/jpeg'}),error:null}));expect(URL.createObjectURL).not.toHaveBeenCalled();
 });
 it('denies malformed source packets without showing empty success or enabling edits',async()=>{
  current={...current,player_id:id(99)};render(<Panel {...props()}/>);fireEvent.click(screen.getByRole('button',{name:'Hồ sơ nhận diện'}));await screen.findByRole('alert');expect(screen.getByRole('button',{name:'Lưu nhận diện'})).toBeDisabled();
 });
 it('cannot submit details while the selected image is still being prepared',async()=>{
  let resolve!:(v:unknown)=>void;f.prepare.mockImplementation(()=>new Promise(r=>resolve=r));render(<Panel {...props()}/>);await open();await details();
  fireEvent.change(screen.getByLabelText('Chọn ảnh nhận diện'),{target:{files:[new File(['x'],'p.png',{type:'image/png'})]}});
  expect(screen.getByRole('button',{name:'Lưu nhận diện'})).toBeDisabled();
  await act(async()=>resolve(new NodeBlob([Uint8Array.from([255,216,255,217])],{type:'image/jpeg'})));await screen.findByAltText('Ảnh nhận diện xem trước');expect(f.rpc.mock.calls.some(c=>c[0]==='save_reception_registration_identity_v1')).toBe(false);
 });
 it('refuses a mismatched saved receipt and keeps the exact pending command for investigation',async()=>{
  const original=f.rpc.getMockImplementation()!;f.rpc.mockImplementation((name,args)=>{const result=original(name,args);if(name==='save_reception_registration_identity_v1'){const r=receipts.get(args.p_request_id)!;return response({...r,player_id:id(99)});}return result;});
  render(<Panel {...props()}/>);await open();await details();fireEvent.click(screen.getByRole('button',{name:'Lưu nhận diện'}));await screen.findByRole('alert');expect(readIdentityJournal(localStorage,scope)?.state).toBe('pending');expect(screen.queryByText('Đã xác nhận hồ sơ được lưu.')).toBeNull();
 });
 it('can cancel a photo whose prepare never reached the server without uploading it',async()=>{
  const original=f.rpc.getMockImplementation()!;let failPrepare=true;f.rpc.mockImplementation((name,args)=>name==='save_reception_registration_identity_v1'&&failPrepare?response(null,{code:'NETWORK'}):original(name,args));
  render(<Panel {...props()}/>);await open();await details();fireEvent.change(screen.getByLabelText('Chọn ảnh nhận diện'),{target:{files:[new File(['x'],'p.png',{type:'image/png'})]}});await screen.findByAltText('Ảnh nhận diện xem trước');fireEvent.click(screen.getByRole('checkbox'));fireEvent.click(screen.getByRole('button',{name:'Lưu nhận diện'}));await screen.findByRole('button',{name:'Hủy ảnh đang chờ'});expect(receipts.size).toBe(0);
  failPrepare=false;fireEvent.click(screen.getByRole('button',{name:'Hủy ảnh đang chờ'}));await screen.findByText('Đã xác nhận hủy ảnh đang chờ.');expect(f.upload).not.toHaveBeenCalled();expect(current.revision).toBe(0);expect(readIdentityJournal(localStorage,scope)?.state).toBe('cancelled');
 });
 it('reports invalid backend scope without an endless loading state or any request',async()=>{
  vi.stubEnv('VITE_SUPABASE_URL','invalid');render(<Panel {...props()}/>);fireEvent.click(screen.getByRole('button',{name:'Hồ sơ nhận diện'}));await screen.findByRole('alert');expect(f.rpc).not.toHaveBeenCalled();expect(screen.queryByText('Đang xác minh hồ sơ nhận diện…')).toBeNull();
 });
 it('evicts data for Storage transport400 with semantic403 after upload',async()=>{
  f.upload.mockResolvedValue({data:null,error:{status:400,statusCode:'403'}});const p=props();render(<Panel {...p}/>);await open();await details();
  fireEvent.change(screen.getByLabelText('Chọn ảnh nhận diện'),{target:{files:[new File(['x'],'p.png',{type:'image/png'})]}});await screen.findByAltText('Ảnh nhận diện xem trước');fireEvent.click(screen.getByRole('checkbox'));fireEvent.click(screen.getByRole('button',{name:'Lưu nhận diện'}));
  await waitFor(()=>expect(p.onUnavailable).toHaveBeenCalledTimes(1));expect(screen.queryByRole('img')).toBeNull();expect(screen.queryByDisplayValue('000000000077')).toBeNull();
 });
 it('rechecks current authority when a private image read returns opaque400 after snapshot',async()=>{
  current={...current,revision:1,portrait_id:id(9),updated_by:id(1),updated_at:'2026-12-09T00:00:00Z'};f.download.mockImplementation(async()=>{deny=true;return{data:null,error:{status:400}};});const p=props();render(<Panel {...p}/>);fireEvent.click(screen.getByRole('button',{name:'Hồ sơ nhận diện'}));
  await waitFor(()=>expect(p.onUnavailable).toHaveBeenCalledTimes(1));expect(f.rpc.mock.calls.filter(c=>c[0]==='get_reception_registration_identity_v1')).toHaveLength(2);expect(screen.queryByRole('img')).toBeNull();expect(f.upload).not.toHaveBeenCalled();
 });
 it('does not label a missing image as permission loss when the scoped recheck still succeeds',async()=>{
  current={...current,revision:1,portrait_id:id(9),updated_by:id(1),updated_at:'2026-12-09T00:00:00Z'};f.download.mockResolvedValue({data:null,error:{status:400}});const p=props();render(<Panel {...p}/>);fireEvent.click(screen.getByRole('button',{name:'Hồ sơ nhận diện'}));await screen.findByRole('alert');
  expect(f.rpc.mock.calls.filter(c=>c[0]==='get_reception_registration_identity_v1')).toHaveLength(2);expect(p.onUnavailable).not.toHaveBeenCalled();expect(screen.queryByRole('img')).toBeNull();expect(f.upload).not.toHaveBeenCalled();
 });
});
