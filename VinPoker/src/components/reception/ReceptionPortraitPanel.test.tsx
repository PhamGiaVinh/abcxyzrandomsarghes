import {Blob as NodeBlob} from 'node:buffer';
import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {beforeEach,describe,expect,it,vi} from 'vitest';
import {portraitKey,readPortraitJournal} from './receptionPortraitIntent';
const f=vi.hoisted(()=>({rpc:vi.fn(),upload:vi.fn(),prepare:vi.fn(),actor:'00000000-0000-4000-8000-000000000001',session:{access_token:'fixture-token-a'},version:null as string|null,prepared:new Map<string,string|null>(),published:new Set<string>(),cancelled:new Set<string>(),getFail:false}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:f.actor},session:f.session,loading:false})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:f.rpc,storage:{from:()=>({upload:f.upload})}}}));
vi.mock('@/components/players/ClubPlayerPortrait',()=>({preparePortrait:f.prepare}));
import Panel from './ReceptionPortraitPanel';
const club='00000000-0000-4000-8000-000000000002',member='00000000-0000-4000-8000-000000000003',backend='https://portrait.example.test',originalActor='00000000-0000-4000-8000-000000000001';
const scope=()=>({actor:originalActor,club,member,backend});
const image=(id:string)=>backend+'/storage/v1/object/public/club-player-portraits/'+id+'.jpg';
const props=()=>({clubId:club,memberId:member,name:'TEST Guest',onCurrent:vi.fn(),onUnavailable:vi.fn()});
const packet=(id:string)=>{const published=f.published.has(id),cancelled=f.cancelled.has(id);return {id,club_id:club,member_id:member,actor_id:originalActor,replaces:f.prepared.get(id),state:published?'published':cancelled?'cancelled':'prepared',published_at:published?'2026-12-06T00:00:00Z':null,cancelled_at:cancelled?'2026-12-06T00:05:00Z':null,expires_at:'2026-12-06T00:30:00Z',current_version:f.version,is_current:published&&id===f.version,url:published?image(id):null,can_retry:!published&&!cancelled};};
const response=(data:unknown,error:unknown=null)=>{const p=Promise.resolve({data,error});return Object.assign(p,{setHeader:()=>p});};
async function open(){fireEvent.click(screen.getByRole('button',{name:'Ảnh hồ sơ khách'}));await waitFor(()=>expect(screen.getByLabelText('Chọn ảnh')).not.toBeDisabled());}
async function choose(){fireEvent.change(screen.getByLabelText('Chọn ảnh'),{target:{files:[new File(['source'],'photo.png',{type:'image/png'})]}});await screen.findByAltText('Ảnh xem trước');}
async function save(){fireEvent.click(screen.getByRole('checkbox'));fireEvent.click(screen.getByRole('button',{name:'Lưu ảnh hồ sơ'}));}
describe('Reception guest portrait recovery UI',()=>{
 beforeEach(()=>{
  vi.unstubAllEnvs();vi.stubEnv('VITE_CLUB_PLAYER_PORTRAITS','true');vi.stubEnv('VITE_SUPABASE_URL',backend);localStorage.clear();f.actor=originalActor;f.session={access_token:'fixture-token-a'};f.version=null;f.prepared.clear();f.published.clear();f.cancelled.clear();f.getFail=false;f.rpc.mockReset();f.upload.mockReset();f.prepare.mockReset();
  Object.defineProperty(navigator,'locks',{configurable:true,value:{request:async(_key:string,_options:unknown,fn:(lock:unknown)=>unknown)=>fn({name:'fixture-lock'})}});
  f.prepare.mockImplementation(async()=>new NodeBlob([Uint8Array.from([255,216,255,217])],{type:'image/jpeg'}));
  f.rpc.mockImplementation((name:string,args:Record<string,unknown>)=>{
   if(name==='club_player_portrait_v1'){
    if(args.p_action==='prepare')f.prepared.set(args.p_upload as string,args.p_expected as string|null);
    return response({club,member,name:'TEST Guest',version:f.version,url:f.version?image(f.version):null});
   }
   if(name==='reception_portrait_receipt_v1'){
    if(f.getFail)return response(null,{code:'NETWORK'});const id=args.p_upload_id as string;if(!f.prepared.has(id))return response(null);
    return response(packet(id));
   }
   if(name==='cancel_reception_portrait_v1'){const id=args.p_upload_id as string;if(!f.published.has(id))f.cancelled.add(id);return response(packet(id));}
   throw Error('unexpected RPC');
  });
  f.upload.mockImplementation(async(path:string)=>{const id=path.slice(0,-4);f.published.add(id);f.version=id;return {data:{path},error:null};});
 });
 it('is lazy and stays absent when the portrait flag is off',async()=>{
  vi.stubEnv('VITE_CLUB_PLAYER_PORTRAITS','false');const view=render(<Panel {...props()}/>);expect(screen.queryByRole('button')).toBeNull();expect(f.rpc).not.toHaveBeenCalled();
  vi.stubEnv('VITE_CLUB_PLAYER_PORTRAITS','true');view.rerender(<Panel {...props()}/>);expect(f.rpc).not.toHaveBeenCalled();await open();expect(f.upload).not.toHaveBeenCalled();expect(f.rpc.mock.calls.map(c=>c[0])).toEqual(['club_player_portrait_v1']);
 });
 it('requires explicit display consent and persists exact JPEG before Storage upload',async()=>{
  const p=props();f.upload.mockImplementation(async(path:string,blob:Blob)=>{const row=readPortraitJournal(localStorage,scope());expect(row?.state).toBe('pending');expect(row?.intent.id+'.jpg').toBe(path);expect(blob.type).toBe('image/jpeg');expect(blob.size).toBe(4);const id=path.slice(0,-4);f.published.add(id);f.version=id;return {data:{path},error:null};});
  render(<Panel {...p}/>);await open();await choose();expect(screen.getByRole('button',{name:'Lưu ảnh hồ sơ'})).toBeDisabled();expect(localStorage.length).toBe(0);expect(f.upload).not.toHaveBeenCalled();await save();
  await screen.findByText('Đã xác nhận ảnh đã lưu.');expect(readPortraitJournal(localStorage,scope())?.state).toBe('settled');expect(localStorage.getItem(portraitKey(scope()))).not.toContain('/9j/2Q==');expect(f.upload).toHaveBeenCalledTimes(1);expect(p.onCurrent).toHaveBeenLastCalledWith(image(f.version!));
 });
 it('reopens after a lost upload acknowledgement and confirms with GET only',async()=>{
  f.upload.mockImplementation(async(path:string)=>{const id=path.slice(0,-4);f.published.add(id);f.version=id;return {data:null,error:{code:'NETWORK'}};});
  render(<Panel {...props()}/>);await open();await choose();await save();await screen.findByRole('button',{name:'Xác nhận lượt tải'});const writes=f.rpc.mock.calls.filter(c=>c[1]?.p_action==='prepare').length;
  fireEvent.click(screen.getByRole('button',{name:'Ảnh hồ sơ khách'}));fireEvent.click(screen.getByRole('button',{name:'Ảnh hồ sơ khách'}));await screen.findByRole('button',{name:'Xác nhận lượt tải'});expect(f.upload).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button',{name:'Xác nhận lượt tải'}));await waitFor(()=>expect(readPortraitJournal(localStorage,scope())?.state).toBe('settled'));expect(f.rpc.mock.calls.filter(c=>c[1]?.p_action==='prepare')).toHaveLength(writes);expect(f.upload).toHaveBeenCalledTimes(1);
 });
 it('retains an unknown upload and explicitly retries the same nonce and image',async()=>{
  f.upload.mockResolvedValueOnce({data:null,error:{code:'NETWORK'}});render(<Panel {...props()}/>);await open();await choose();await save();await screen.findByRole('button',{name:'Tải lại đúng ảnh'});const first=readPortraitJournal(localStorage,scope());expect(first?.state).toBe('pending');expect(screen.queryByLabelText('Chọn ảnh')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Tải lại đúng ảnh'}));await waitFor(()=>expect(readPortraitJournal(localStorage,scope())?.state).toBe('settled'));expect(f.upload).toHaveBeenCalledTimes(2);expect(f.upload.mock.calls[0][0]).toBe(f.upload.mock.calls[1][0]);const prepared=f.rpc.mock.calls.filter(c=>c[1]?.p_action==='prepare');expect(prepared).toHaveLength(2);expect(prepared[0][1]).toEqual(prepared[1][1]);
 });
 it('cancels only the pending nonce and releases its JPEG after server confirmation',async()=>{
  f.version='00000000-0000-4000-8000-000000000099';const original=f.version;f.upload.mockResolvedValueOnce({data:null,error:{code:'NETWORK'}});render(<Panel {...props()}/>);await open();await choose();await save();await screen.findByRole('button',{name:'Tải lại đúng ảnh'});const pending=readPortraitJournal(localStorage,scope())!;
  fireEvent.click(screen.getByRole('button',{name:'Hủy lượt tải đang chờ'}));await waitFor(()=>expect(readPortraitJournal(localStorage,scope())?.state).toBe('cancelled'));
  expect(f.rpc.mock.calls.filter(c=>c[0]==='cancel_reception_portrait_v1')[0][1]).toEqual({p_club_id:club,p_member_id:member,p_upload_id:pending.intent.id,p_expected:original});expect(f.version).toBe(original);expect(f.upload).toHaveBeenCalledTimes(1);expect(screen.getByLabelText('Chọn ảnh')).not.toBeDisabled();expect(localStorage.getItem(portraitKey(scope()))).not.toContain('/9j/2Q==');
 });
 it('recovers a lost cancellation acknowledgement with read-only confirmation after reopen',async()=>{
  const previous=f.rpc.getMockImplementation()!;f.rpc.mockImplementation((name:string,args:Record<string,unknown>)=>{if(name==='cancel_reception_portrait_v1'){f.cancelled.add(args.p_upload_id as string);return response(null,{code:'NETWORK'});}return previous(name,args);});
  f.upload.mockResolvedValueOnce({data:null,error:{code:'NETWORK'}});render(<Panel {...props()}/>);await open();await choose();await save();await screen.findByRole('button',{name:'Tải lại đúng ảnh'});fireEvent.click(screen.getByRole('button',{name:'Hủy lượt tải đang chờ'}));await screen.findByRole('button',{name:'Xác nhận hủy'});expect(readPortraitJournal(localStorage,scope())?.state).toBe('pending');
  fireEvent.click(screen.getByRole('button',{name:'Ảnh hồ sơ khách'}));fireEvent.click(screen.getByRole('button',{name:'Ảnh hồ sơ khách'}));await screen.findByRole('button',{name:'Xác nhận hủy'});fireEvent.click(screen.getByRole('button',{name:'Xác nhận hủy'}));await waitFor(()=>expect(readPortraitJournal(localStorage,scope())?.state).toBe('cancelled'));expect(f.rpc.mock.calls.filter(c=>c[0]==='cancel_reception_portrait_v1')).toHaveLength(1);expect(f.upload).toHaveBeenCalledTimes(1);
 });
 it('does not cancel another tab new intent from a stale visible pending action',async()=>{
  f.upload.mockResolvedValueOnce({data:null,error:{code:'NETWORK'}});render(<Panel {...props()}/>);await open();await choose();await save();await screen.findByRole('button',{name:'Tải lại đúng ảnh'});const old=readPortraitJournal(localStorage,scope())!;const replacement={...old.intent,id:'00000000-0000-4000-8000-000000000088'};f.prepared.set(replacement.id,null);f.cancelled.add(old.intent.id);
  Object.defineProperty(navigator,'locks',{configurable:true,value:{request:async(_key:string,_options:unknown,fn:(lock:unknown)=>unknown)=>{localStorage.setItem(portraitKey(scope()),JSON.stringify({state:'pending',intent:replacement}));return fn({name:'fixture-lock'});}}});
  fireEvent.click(screen.getByRole('button',{name:'Hủy lượt tải đang chờ'}));await waitFor(()=>expect(document.querySelector('[aria-busy="true"]')).toBeNull());expect(f.rpc.mock.calls.filter(c=>c[0]==='cancel_reception_portrait_v1')).toHaveLength(0);await screen.findByText('Lượt tải đã thay đổi từ phiên khác. Hãy xác minh lại trước khi thao tác.');expect(readPortraitJournal(localStorage,scope())?.intent.id).toBe(replacement.id);expect(readPortraitJournal(localStorage,scope())?.state).toBe('pending');
 });
 it('does not silently adopt a changed baseline after choosing the image',async()=>{
  render(<Panel {...props()}/>);await open();await choose();f.version='00000000-0000-4000-8000-000000000099';await save();await screen.findByRole('alert');expect(f.upload).not.toHaveBeenCalled();expect(f.rpc.mock.calls.filter(c=>c[1]?.p_action==='prepare')).toHaveLength(0);expect(localStorage.length).toBe(0);expect(screen.queryByAltText('Ảnh xem trước')).toBeNull();
 });
 it('fences a late prepare after the authenticated actor changes',async()=>{
  let resolve!:(v:unknown)=>void;const previous=f.rpc.getMockImplementation()!;f.rpc.mockImplementation((name:string,args:Record<string,unknown>)=>{if(args.p_action==='prepare'){const p=new Promise(r=>{resolve=r;});return Object.assign(p,{setHeader:()=>p});}return previous(name,args);});
  const p=props(),view=render(<Panel {...p}/>);await open();await choose();await save();await waitFor(()=>expect(readPortraitJournal(localStorage,scope())?.state).toBe('pending'));f.actor='00000000-0000-4000-8000-000000000098';f.session={access_token:'fixture-token-b'};view.rerender(<Panel {...p}/>);await act(async()=>resolve({data:{club,member,version:null,url:null},error:null}));expect(f.upload).not.toHaveBeenCalled();expect(readPortraitJournal(localStorage,scope())?.state).toBe('pending');expect(screen.queryByAltText('Ảnh xem trước')).toBeNull();
 });
});
