import { FEATURES } from "@/lib/featureFlags";
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const h=vi.hoisted(()=>({actor:'a',group:'g-a',status:vi.fn(),members:vi.fn(),insert:vi.fn(),session:{access_token:'session-a'},users:{a:{id:'a'},b:{id:'b'}} as Record<string,{id:string}>,read:vi.fn(),write:vi.fn(),rpc:vi.fn(),upload:vi.fn(),nav:vi.fn(),error:vi.fn()}));
vi.mock('react-router-dom',async()=>({...await vi.importActual<typeof import('react-router-dom')>('react-router-dom'),useParams:()=>({groupId:h.group}),useNavigate:()=>h.nav}));
const t=(key:string)=>key;
vi.mock('react-i18next',()=>({useTranslation:()=>({t,i18n:{language:'vi'}})}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:h.users[h.actor],session:h.session,loading:false})}));
vi.mock('sonner',()=>({toast:{error:h.error,success:vi.fn()}}));
vi.mock('@/components/groups/GroupMembersDialog',()=>({GroupMembersDialog:()=>null}));
vi.mock('@/components/groups/InviteLinkDialog',()=>({InviteLinkDialog:()=>null}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{
 rpc:h.rpc,
 from:(table:string)=>{let action='read',values:unknown;const filters:Record<string,string>={};const q={
  select:()=>q,gt:(_:string,t:string)=>{filters.after=t;return q;},neq:(_:string,id:string)=>{filters.except=id;return q;},abortSignal:()=>q,gte:(_:string,stamp:string)=>{filters.since=stamp;return q;},eq:(key:string,value:string)=>{filters[key]=value;return q;},lt:(key:string,value:string)=>{filters['before_'+key]=value;return q;},
  or:(value:string)=>{filters.or=value;filters.before_created_at=value.match(/^created_at\.lt\.([^,]+)/)?.[1]??'';return q;},
  is:()=>q,in:()=>q,order:(key:string)=>{filters.order=filters.order?`${filters.order},${key}`:key;return q;},limit:()=>q,
  update:(value:unknown)=>{values=value;action='update';return q;},insert:(value:unknown)=>{action='insert';values=value;return q;},
  single:()=>h.write(table,action,filters,values),maybeSingle:()=>h.read(table,filters),
  then:(resolve:(value:unknown)=>unknown,reject:(error:unknown)=>unknown)=>Promise.resolve(action==='read'?h.read(table,filters):h.write(table,action,filters,values)).then(resolve,reject),
 };return q;},storage:{from:()=>({upload:h.upload,getPublicUrl:()=>({data:{publicUrl:'http://test.invalid/attachment'}})})},channel:()=>{const c={on:(_:string,filter:{table?:string;event:string},cb:()=>void)=>{if(filter.table==='chat_group_messages'&&filter.event==='INSERT')h.insert.mockImplementation(cb);if(filter.table==='chat_group_members')h.members.mockImplementation(cb);return c;},subscribe:(cb:()=>void)=>{h.status.mockImplementation(cb);return c;},send:vi.fn()};return c;},removeChannel:vi.fn(),
}}));
import GroupChat from './GroupChat';
const view=()=> <MemoryRouter><GroupChat/></MemoryRouter>;
function deferred(){let resolve!:(value:unknown)=>void;const promise=new Promise(r=>{resolve=r;});return{promise,resolve};}
beforeEach(()=>{
 sessionStorage.clear();
 Object.defineProperty(HTMLElement.prototype,'scrollTo',{configurable:true,value:vi.fn()});
 h.actor='a';h.group='g-a';h.session={access_token:'session-a'};h.nav.mockReset();h.error.mockReset();
 h.upload.mockReset();
 h.rpc.mockReset();vi.stubGlobal('confirm',()=>true);
 h.read.mockReset().mockImplementation((table,filters)=>({data:table==='chat_groups'?{id:filters.id,name:filters.id,is_public:false,created_by:'owner',deleted_at:null}
  :table==='chat_group_members'?(filters.user_id?{user_id:h.actor}:[{user_id:h.actor}]):table==='profiles'?[]:[{id:'m-a',group_id:filters.group_id,sender_id:'peer',content:'PRIVATE GROUP MESSAGE',created_at:'2026-10-18T00:00:00Z'}],error:null}));
 h.write.mockReset().mockResolvedValue({data:null,error:null});
});
afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllGlobals();});
describe('GroupChat scoped reads',()=>{
 it.each(['member','removed','offline','lost'])('masks cached group content until a fresh check on browser Back (%s)',async scenario=>{
  const normal=h.read.getMockImplementation()!,gate=deferred();
  render(view());await screen.findByText('PRIVATE GROUP MESSAGE');
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'LOCAL DRAFT'}});
  h.read.mockClear().mockImplementation((table,filters)=>table==='chat_group_members'?gate.promise:normal(table,filters));
  await act(async()=>h.status('SUBSCRIBED'));
  fireEvent(window,new PageTransitionEvent('pagehide',{persisted:true}));
  expect(screen.queryByText('PRIVATE GROUP MESSAGE')).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
  await act(async()=>gate.resolve({data:[{user_id:'a'}],error:null}));
  expect(screen.queryByText('PRIVATE GROUP MESSAGE')).toBeNull();
  const fresh=deferred();
  h.read.mockClear().mockImplementation((table,filters)=>table==='chat_group_members'?fresh.promise:normal(table,filters));
  const online=vi.spyOn(navigator,'onLine','get').mockReturnValue(scenario!=='offline');
  try{
   await act(async()=>{fireEvent(window,new PageTransitionEvent('pageshow',{persisted:true}));});
   expect(screen.queryByText('PRIVATE GROUP MESSAGE')).toBeNull();
   if(scenario==='lost'){
    await act(async()=>{fireEvent(window,new Event('offline'));});
    expect(screen.getByText('groupPaging.verifyFailed')).toBeVisible();
    expect(screen.queryByText('PRIVATE GROUP MESSAGE')).toBeNull();
    await act(async()=>{fireEvent(window,new Event('online'));});
   }
   if(scenario==='offline'){
    expect(h.read).not.toHaveBeenCalled();
    expect(screen.getByText('groupPaging.verifyFailed')).toBeVisible();
    online.mockReturnValue(true);
    await act(async()=>{fireEvent(window,new Event('online'));});
   }
   await act(async()=>fresh.resolve({data:scenario==='removed'?[]:[{user_id:'a'}],error:null}));
   if(scenario==='removed'){
    await screen.findByText('groupChat.chat.forbidden');
    expect(h.read.mock.calls.some(([table])=>table==='chat_group_messages')).toBe(false);
   }else{
    await screen.findByText('PRIVATE GROUP MESSAGE');
    expect(screen.getByRole('textbox')).toHaveValue('LOCAL DRAFT');
   }
   expect(h.write).not.toHaveBeenCalled();
  }finally{online.mockRestore();}
 });
 describe('personal unread position in a group',()=>{
  function seed(total:number,seen:number){
   const normal=h.read.getMockImplementation()!;
   const rows=Array.from({length:total},(_,i)=>({group_id:h.group,sender_id:'peer',id:'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),content:'Post '+(i+1),created_at:'2026-10-18T00:00:00.'+String(i+1).padStart(6,'0')+'Z',deleted_at:null as string|null}));
   h.read.mockImplementation((table,f)=>{
    if(table==='chat_group_members'&&f.user_id===h.actor)return {data:{user_id:h.actor,last_read_at:rows[seen-1].created_at}};
    if(table!=='chat_group_messages')return normal(table,f);
    const data=rows.filter(r=>!r.deleted_at&&(!f.before_created_at||r.created_at<f.before_created_at));
    if(f.after)return {data:data.filter(r=>r.created_at>f.after&&r.sender_id!==f.except).slice(0,1)};
    return {data:data.reverse().slice(0,50)};
   });
   return rows;
  }
  it('opens at the first received post, ignoring deleted, own and already-read rows',async()=>{
   const rows=seed(501,376);rows[376].deleted_at=rows[376].created_at;rows[377].sender_id=h.actor;
   render(view());
   const mark=await screen.findByText('workChat.unreadStart');
   expect(mark.closest('[data-find-id]')).toHaveAttribute('data-find-id',rows[378].id);
   expect(screen.getAllByText('Post 501')).toHaveLength(1);
   expect(screen.queryByText('Post 377')).toBeNull();
   expect(h.read).toHaveBeenCalledWith('chat_group_messages',expect.objectContaining({group_id:h.group,after:rows[375].created_at,except:h.actor}));
   expect(h.write).not.toHaveBeenCalled();
  });
  it('keeps large unread histories bounded and moves to the marker on explicit continuation',async()=>{
   const rows=seed(181,10);
   render(view());fireEvent.click(await screen.findByText('workChat.earlierUnread'));
   const mark=await screen.findByText('workChat.unreadStart');
   expect(mark.closest('[data-find-id]')).toHaveAttribute('data-find-id',rows[10].id);
   expect(screen.queryByText('workChat.earlierUnread')).toBeNull();
  });
  it('revokes a group when a continuation loses permission before rendering',async()=>{
   seed(181,10);
   render(view());const more=await screen.findByText('workChat.earlierUnread');
   const normal=h.read.getMockImplementation()!;
   h.read.mockImplementation((table,f)=>table==='chat_group_messages'?{error:{code:'42501'}}:normal(table,f));
   fireEvent.click(more);
   await screen.findByText('groupChat.chat.forbidden');
   expect(screen.queryByText('Post 181')).toBeNull();expect(h.write).not.toHaveBeenCalled();
  });
  it('does not treat an empty RLS page as end of history after membership removal',async()=>{
   seed(181,10);
   render(view());const more=await screen.findByText('workChat.earlierUnread');
   const normal=h.read.getMockImplementation()!;
   h.read.mockImplementation((table,f)=>table==='chat_group_messages'?{data:[]}:
    table==='chat_group_members'?{data:[]}:normal(table,f));
   fireEvent.click(more);
   await screen.findByText('groupChat.chat.forbidden');
   expect(screen.queryByText('Post 181')).toBeNull();expect(h.write).not.toHaveBeenCalled();
  });
  it('does not add a divider after a second device has already read the group',async()=>{
   seed(30,30);render(view());await screen.findByText('Post 30');
   expect(screen.queryByText('workChat.unreadStart')).toBeNull();
  });
 });

 it('clears private history and drafts immediately on same-actor session replacement',async()=>{
  const mounted=render(view());await screen.findByText('PRIVATE GROUP MESSAGE');
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'OLD SESSION PRIVATE DRAFT'}});
  h.read.mockImplementation(()=>new Promise(()=>{}));h.session={access_token:'session-b'};
  mounted.rerender(view());
  expect(screen.queryByText('PRIVATE GROUP MESSAGE')).toBeNull();
  expect(screen.queryByDisplayValue('OLD SESSION PRIVATE DRAFT')).toBeNull();
  expect(screen.getByRole('textbox')).toBeDisabled();
 });
 it('rejects a delayed initial read from a replaced session of the same actor',async()=>{
  const delayed=deferred(),normal=h.read.getMockImplementation()!;let reads=0;
  h.read.mockImplementation((table,filters)=>table==='chat_group_messages'&&++reads===1?delayed.promise:normal(table,filters));
  const mounted=render(view());await waitFor(()=>expect(h.read.mock.calls.some(([table])=>table==='chat_group_messages')).toBe(true));
  h.session={access_token:'session-b'};mounted.rerender(view());
  await screen.findByText('PRIVATE GROUP MESSAGE');h.write.mockClear();
  await act(async()=>delayed.resolve({data:[{id:'old-session-message',group_id:'g-a',sender_id:'peer',content:'LATE SESSION PRIVATE MESSAGE',created_at:'2026-10-18T00:00:00Z'}],error:null}));
  expect(screen.queryByText('LATE SESSION PRIVATE MESSAGE')).toBeNull();expect(h.write).not.toHaveBeenCalled();
 });
 it.each(['chat_groups','chat_group_members','chat_group_messages','profiles'])('bounds a hung initial %s read and ignores late data after retry',async(table)=>{
  vi.useFakeTimers();const normal=h.read.getMockImplementation()!,hung=deferred();let fail=true;
  h.read.mockImplementation((name,filters)=>name===table&&fail?hung.promise:normal(name,filters));
  render(view());await act(async()=>{await vi.advanceTimersByTimeAsync(20000);});
  expect(screen.getByRole('button',{name:'groupPaging.retryRoom'})).toBeEnabled();
  expect(h.write).not.toHaveBeenCalled();
  fail=false;fireEvent.click(screen.getByRole('button',{name:'groupPaging.retryRoom'}));
  await act(async()=>{await vi.advanceTimersByTimeAsync(1);});
  expect(screen.getByText('PRIVATE GROUP MESSAGE')).toBeTruthy();
  await act(async()=>hung.resolve(table==='chat_groups'?{data:{id:'g-a',name:'LATE OLD GROUP',created_by:'owner',is_public:false},error:null}
   :table==='profiles'?{data:[{user_id:'peer',display_name:'LATE OLD PROFILE'}],error:null}
   :{data:[],error:null}));
  expect(screen.queryByText('LATE OLD GROUP')).toBeNull();expect(screen.queryByText('LATE OLD PROFILE')).toBeNull();
  expect(screen.getByText('PRIVATE GROUP MESSAGE')).toBeTruthy();
 });
 const page=()=>Array.from({length:50},(_,n)=>({id:`81100000-0000-4000-8000-${String(n+1).padStart(12,'0')}`,group_id:'g-a',sender_id:'peer',content:`CURRENT PAGE ${n}`,created_at:new Date(Date.UTC(2026,9,18,0,0,n)).toISOString()}));
 it('checks the actor directly when the membership list is truncated on open and resume', async()=>{
  const normal=h.read.getMockImplementation()!;
  h.read.mockImplementation((table,filters)=>table==='chat_group_members'?
    (filters.user_id?{data:{user_id:'a'}}:{data:[{user_id:'other'}],count:1001}):normal(table,filters));
  render(view());await screen.findByText('PRIVATE GROUP MESSAGE');
  await act(async()=>{h.status('SUBSCRIBED');});
  expect(screen.getByText('PRIVATE GROUP MESSAGE')).toBeVisible();
  expect(h.read.mock.calls.filter(([table,filters])=>table==='chat_group_members'&&filters.user_id==='a'&&filters.group_id==='g-a')).toHaveLength(2);
 });
 it('retires an open group if the membership removal event never arrives', async()=>{
  vi.useFakeTimers();
  await act(async()=>{render(view());});
  expect(screen.getByText('PRIVATE GROUP MESSAGE')).toBeVisible();
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'draft'}});
  const normal=h.read.getMockImplementation()!;
  h.read.mockClear().mockImplementation((table,filters)=>table==='chat_group_members'?{data:[]}:normal(table,filters));
  await act(async()=>vi.advanceTimersByTimeAsync(30000));
  expect(screen.getByText('groupChat.chat.forbidden')).toBeVisible();
  expect(screen.queryByText('PRIVATE GROUP MESSAGE')).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
  await act(async()=>vi.advanceTimersByTimeAsync(90000));
  expect(h.read.mock.calls.filter(([table])=>table==='chat_group_members')).toEqual([
    ['chat_group_members',expect.objectContaining({group_id:'g-a',user_id:'a'})],
  ]);
  expect(h.read.mock.calls.some(([table])=>table==='chat_group_messages')).toBe(false);
  expect(h.write).not.toHaveBeenCalled();
 });

 it('recovers a failed membership check and keeps the draft without sending anything', async()=>{
  render(view());await screen.findByText('PRIVATE GROUP MESSAGE');
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'keep me'}});
  vi.useFakeTimers();
  const normal=h.read.getMockImplementation()!;
  h.read.mockImplementation((table,filters)=>table==='chat_group_members'?{data:null,error:{message:'network'}}:normal(table,filters));
  await act(async()=>h.status('SUBSCRIBED'));
  expect(screen.getByText('groupPaging.verifyFailed')).toBeVisible();
  h.read.mockImplementation(normal);
  await act(async()=>vi.advanceTimersByTimeAsync(30000));
  expect(screen.getByText('PRIVATE GROUP MESSAGE')).toBeVisible();
  expect(screen.getByRole('textbox')).toHaveValue('keep me');
  expect(h.write).not.toHaveBeenCalled();
 });

 it('rechecks membership first during an outage and cancels a stale check when the channel returns',async()=>{
  render(view());await screen.findByText('PRIVATE GROUP MESSAGE');
  vi.useFakeTimers();
  const normal=h.read.getMockImplementation()!, pending=deferred();
  h.read.mockClear().mockImplementation((table,filters)=>table==='chat_group_members'?pending.promise:normal(table,filters));
  act(()=>h.status('CHANNEL_ERROR'));
  await act(async()=>vi.advanceTimersByTimeAsync(30000));
  expect(h.read.mock.calls.filter(([table])=>table==='chat_group_members')).toHaveLength(1);
  expect(h.read.mock.calls.some(([table])=>table==='chat_group_messages')).toBe(false);
  h.read.mockImplementation(normal);
  await act(async()=>h.status('SUBSCRIBED'));
  await act(async()=>pending.resolve({data:[]}));
  expect(screen.getByText('PRIVATE GROUP MESSAGE')).toBeVisible();
  expect(screen.queryByText('groupChat.chat.forbidden')).toBeNull();
 });

 it('does not read membership or history on a background timer with a healthy hidden room', async()=>{
  render(view());await screen.findByText('PRIVATE GROUP MESSAGE');
  vi.useFakeTimers();
  h.read.mockClear();
  const visible=vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');
  try {
    await act(async()=>vi.advanceTimersByTimeAsync(90000));
    expect(h.read).not.toHaveBeenCalled();
    visible.mockReturnValue('visible');
    await act(async()=>{document.dispatchEvent(new Event('visibilitychange'));});
    h.read.mockClear();
    await act(async()=>vi.advanceTimersByTimeAsync(30000));
    expect(h.read.mock.calls.filter(([table])=>table==='chat_group_members')).toHaveLength(1);
    expect(h.read.mock.calls.some(([table])=>table==='chat_group_messages')).toBe(false);
  } finally {visible.mockRestore();}
 });

 it.each([{data:null,error:{message:'timeout'}},{data:[{user_id:'other'}],error:null}])('pauses delayed uploads during an uncertain membership check and keeps the draft',async response=>{
  vi.useFakeTimers();
  let mounted!:ReturnType<typeof render>;
  await act(async()=>{mounted=render(view());});
  const delayed=deferred();
  h.upload.mockReturnValue(delayed.promise);
  const normal=h.read.getMockImplementation()!;
  const file=mounted.container.querySelector('input[type="file"]')!;
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'draft during check'}});
  fireEvent.change(file,{target:{files:[new File(['TEST'],'test.txt',{type:'text/plain'})]}});
  fireEvent.keyDown(screen.getByRole('textbox'),{key:'Enter'});
  expect(h.upload).toHaveBeenCalledOnce();
  h.read.mockImplementation((table,filters)=>table==='chat_group_members'?response:normal(table,filters));
  await act(async()=>vi.advanceTimersByTimeAsync(30000));
  expect(screen.getByText('groupPaging.verifyFailed')).toBeVisible();
  expect(screen.queryByText('PRIVATE GROUP MESSAGE')).toBeNull();
  h.read.mockImplementation(normal);
  await act(async()=>vi.advanceTimersByTimeAsync(30000));
  expect(screen.getByRole('textbox')).toHaveValue('draft during check');
  vi.useRealTimers();
  await act(async()=>delayed.resolve({error:null}));
  await waitFor(()=>expect(screen.getByRole('button',{name:'threadActions.send'})).toBeEnabled());
  expect(h.write).not.toHaveBeenCalled();
 });

 it('holds receipts and sends until reconnection confirms membership',async()=>{
  let notify!: (entries:{isIntersecting:boolean;intersectionRatio:number}[])=>void;
  vi.stubGlobal('IntersectionObserver',class {
    constructor(cb:typeof notify){notify=cb}
    observe(){}
    disconnect(){}
  });
  render(view());
  await screen.findByText('PRIVATE GROUP MESSAGE');
  act(()=>h.status('CHANNEL_ERROR'));
  const input=screen.getByRole('textbox');
  fireEvent.change(input,{target:{value:'draft during interruption'}});
  await act(async()=>notify([{isIntersecting:true,intersectionRatio:1}]));
  expect(h.write).not.toHaveBeenCalled();
  const send=screen.getByRole('button',{name:'threadActions.send'});
  expect(send).toBeDisabled();
  fireEvent.keyDown(input,{key:'Enter'});
  const wait=deferred(),normal=h.read.getMockImplementation()!;
  h.read.mockImplementation((table,filters)=>table==='chat_group_members'?wait.promise:normal(table,filters));
  await act(async()=>h.status('SUBSCRIBED'));
  expect(send).toBeDisabled();
  expect(h.write).not.toHaveBeenCalled();
  await act(async()=>wait.resolve({data:[{user_id:'a'}],error:null}));
  expect(input).toHaveValue('draft during interruption');
  expect(send).toBeEnabled();
  await act(async()=>notify([{isIntersecting:true,intersectionRatio:1}]));
  expect(h.write).toHaveBeenCalledTimes(1);
  expect(h.write.mock.calls[0].slice(0,2)).toEqual(['chat_group_members','update']);
 });
 it('keeps a disconnected draft local and rejects late channel messages before membership recovery',async()=>{
  render(view());await screen.findByText('PRIVATE GROUP MESSAGE');
  act(()=>window.dispatchEvent(new Event('offline')));
  const input=screen.getByRole('textbox');
  fireEvent.change(input,{target:{value:'not yet sent'}});
  fireEvent.keyDown(input,{key:'Enter'});
  await act(async()=>h.insert({new:{id:'late',sender_id:'peer',group_id:'g-a',created_at:'2026-10-19T00:00:00Z',content:'AFTER DISCONNECT'}}));
  expect(screen.queryByText('AFTER DISCONNECT')).toBeNull();
  expect(h.write).not.toHaveBeenCalled();
  const normal=h.read.getMockImplementation()!;
  h.read.mockImplementation((table,filters)=>table==='chat_group_members'?{data:[]}:normal(table,filters));
  await act(async()=>window.dispatchEvent(new Event('online')));
  await screen.findByText('groupChat.chat.forbidden');
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(h.write).not.toHaveBeenCalled();
 });
 it('discards the older page requested before a channel loss even when its response follows recovery',async()=>{
  const normal=h.read.getMockImplementation()!,older=deferred();
  h.read.mockImplementation((table,filters)=>table!=='chat_group_messages'?normal(table,filters):
    filters.before_created_at?older.promise:{data:page(),error:null});
  render(view());await screen.findByText('CURRENT PAGE 1');
  fireEvent.click(screen.getByRole('button',{name:'directChat.older'}));
  await waitFor(()=>expect(h.read.mock.calls.some(([,f])=>f.before_created_at)).toBe(true));
  act(()=>h.status('CLOSED'));
  await act(async()=>h.status('SUBSCRIBED'));
  await act(async()=>older.resolve({data:[{...page()[0],id:'late',content:'STALE PAGE'}],error:null}));
  expect(screen.queryByText('STALE PAGE')).toBeNull();
  expect(screen.getByText('CURRENT PAGE 1')).toBeVisible();
 });
 it('does not restart membership checks for an echo already present in the recovered page',async()=>{
  const normal=h.read.getMockImplementation()!,wait=deferred();
  render(view());await screen.findByText('PRIVATE GROUP MESSAGE');
  act(()=>h.status('TIMED_OUT'));
  h.read.mockClear().mockImplementation((table,filters)=>table==='chat_group_members'?wait.promise:normal(table,filters));
  await act(async()=>h.status('SUBSCRIBED'));
  await act(async()=>h.insert({new:{id:'m-a',sender_id:'peer',group_id:'g-a',created_at:'2026-10-18T00:00:00Z',content:'PRIVATE GROUP MESSAGE'}}));
  await act(async()=>wait.resolve({data:[{user_id:'a'}],error:null}));
  expect(h.read.mock.calls.filter(([table])=>table==='chat_group_members')).toHaveLength(1);
  expect(screen.getAllByText('PRIVATE GROUP MESSAGE')).toHaveLength(1);
 });
 it('checks membership before any recovery read and closes the thread after offline removal',async()=>{
  render(view());await screen.findByText('PRIVATE GROUP MESSAGE');
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'GROUP DRAFT'}});
  const normal=h.read.getMockImplementation()!;
  h.read.mockClear().mockImplementation((table,filters)=>table==='chat_group_members'?{data:[]}:normal(table,filters));
  await act(async()=>window.dispatchEvent(new Event('online')));
  await screen.findByText('groupChat.chat.forbidden');
  expect(screen.queryByText('PRIVATE GROUP MESSAGE')).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(h.read.mock.calls.some(([table])=>table==='chat_group_messages')).toBe(false);
  expect(h.write).not.toHaveBeenCalled();
 });
 it('keeps a failed access check distinct from revocation and recovers the unsent draft on retry',async()=>{
  render(view());await screen.findByText('PRIVATE GROUP MESSAGE');
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'draft not sent'}});
  const normal=h.read.getMockImplementation()!;
  h.read.mockImplementation((table,filters)=>table==='chat_group_members'?{data:null,error:{message:'network'}}:normal(table,filters));
  await act(async()=>{h.status('SUBSCRIBED');});
  expect(await screen.findByText('groupPaging.verifyFailed')).toBeVisible();
  expect(screen.queryByText('groupChat.chat.forbidden')).toBeNull();
  expect(screen.queryByText('PRIVATE GROUP MESSAGE')).toBeNull();
  h.read.mockImplementation(normal);
  fireEvent.click(screen.getByRole('button',{name:'dmResume.retry'}));
  await screen.findByText('PRIVATE GROUP MESSAGE');
  expect(screen.getByRole('textbox')).toHaveValue('draft not sent');
  expect(h.write).not.toHaveBeenCalled();
 });
 it('replaces deleted history and merges two tied pages plus a live echo on resume', async()=>{
  const normal=h.read.getMockImplementation()!,stamp='2026-10-18T00:00:00.123456+00:00';
  const rows=Array.from({length:56},(_,i)=>({...page()[0],created_at:stamp,id:'81100000-0000-4000-8000-'+String(56-i).padStart(12,'0'),content:'Recovered '+(56-i)}));
  h.read.mockImplementation((table,filters)=>table!=='chat_group_messages'?normal(table,filters):{data:!filters.since?[{...rows[55],content:'REMOVED OFFLINE',id:'old'}]:filters.or?rows.slice(50):rows.slice(0,51)});
  render(view());await screen.findByText('REMOVED OFFLINE');
  await act(async()=>{h.status('SUBSCRIBED');h.insert({new:rows[0]});});
  await screen.findByText('Recovered 1');
  expect(screen.getAllByText(/^Recovered /).map(x=>x.textContent)).toEqual(rows.slice().reverse().map(x=>x.content));
  expect(screen.queryByText('REMOVED OFFLINE')).toBeNull();
  expect(h.read.mock.calls.filter(([table,filters])=>table==='chat_group_messages'&&filters.since)).toHaveLength(2);
 });
 it('does not reload group history for another member read receipt', async()=>{
  render(view());await screen.findByText('PRIVATE GROUP MESSAGE');
  const key={group_id:'g-a',user_id:'peer'};
  h.read.mockClear();
  await act(async()=>{h.members({eventType:'UPDATE',old:key,new:{...key,last_read_at:'2026-10-19T00:00:00Z'}});});
  expect(h.read).not.toHaveBeenCalled();
 });
 it('rejects mixed group rows and keeps retry available on a stalled keyset',async()=>{
  const normal=h.read.getMockImplementation()!;
  const rows=page().reverse();
  let mixed=true;
  h.read.mockImplementation((table,filters)=>table==='chat_group_messages'&&filters.since?
    {data:mixed?[{...rows[0],group_id:'different'}]:[...rows,rows[49]]}:normal(table,filters));
  render(view());await screen.findByText('PRIVATE GROUP MESSAGE');
  await act(async()=>{h.status('SUBSCRIBED');});
  expect(await screen.findByText('groupPaging.verifyFailed')).toBeVisible();
  mixed=false;
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'dmResume.retry'})));
  expect(screen.getByText('groupPaging.verifyFailed')).toBeVisible();
  expect(screen.queryByText('CURRENT PAGE 49')).toBeNull();
  expect(h.read.mock.calls.filter(([table,filters])=>table==='chat_group_messages'&&filters.since)).toHaveLength(3);
 });
 it('a late page cannot reopen a group after a membership change',async()=>{
  const normal=h.read.getMockImplementation()!,late=deferred();
  let member=true;
  h.read.mockImplementation((table,filters)=>table==='chat_group_members'&&!member?{data:[]}:table==='chat_group_messages'&&filters.since?late.promise:normal(table,filters));
  render(view());await screen.findByText('PRIVATE GROUP MESSAGE');
  await act(async()=>{h.status('SUBSCRIBED');});
  member=false;
  await act(async()=>{h.members();});
  await screen.findByText('groupChat.chat.forbidden');
  await act(async()=>late.resolve({data:page()}));
  expect(screen.queryByText('CURRENT PAGE 0')).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
 });
 it('keeps the visible row when history and a new message arrive together', async () => {
  const normal=h.read.getMockImplementation()!,older=deferred();
  h.read.mockImplementation((table,filters)=>table==='chat_group_messages'?(filters.before_created_at?older.promise:{data:page().reverse(),error:null}):normal(table,filters));
  render(view());
  const row=(await screen.findByText('CURRENT PAGE 0')).closest<HTMLElement>('[data-find-id]')!;
  const area=row.closest<HTMLElement>('[data-thread-history]')!;
  Object.defineProperties(area,{
    clientHeight:{get:()=>450},
    scrollHeight:{get:()=>2000+(screen.queryByText('EARLIER')?80:0)+(screen.queryByText('INCOMING')?120:0)},
  });
  area.querySelectorAll<HTMLElement>('[data-find-id]').forEach((node,index)=>{
    node.getBoundingClientRect=()=>({top:70+index*50-area.scrollTop,bottom:120+index*50-area.scrollTop} as DOMRect);
  });
  row.getBoundingClientRect=()=>({top:70-area.scrollTop+(screen.queryByText('EARLIER')?80:0),bottom:120-area.scrollTop+(screen.queryByText('EARLIER')?80:0)} as DOMRect);
  area.scrollTop=65;
  fireEvent.scroll(area);
  await waitFor(()=>expect(h.read.mock.calls.some(([table,filters])=>table==='chat_group_messages'&&filters.before_created_at)).toBe(true));
  await act(async()=>{
    older.resolve({data:[{...page()[0],id:'older',content:'EARLIER',created_at:'2026-10-17T23:59:59Z'}],error:null});
    await h.insert({new:{...page()[0],id:'incoming',content:'INCOMING',created_at:'2026-10-18T00:01:00Z'}});
  });
  await screen.findByText('EARLIER');
  expect(screen.getByText('INCOMING')).toBeVisible();
  expect(screen.getByText('directChat.newMessages')).toBeVisible();
  await act(async()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve())));
  expect(row.getBoundingClientRect().top).toBe(5);
 });
 it('anchors a reader above the fold when a late insert lands before their position',async()=>{
  const normal=h.read.getMockImplementation()!;
  h.read.mockImplementation((table,f)=>table==='chat_group_messages'?{data:page().reverse(),error:null}:normal(table,f));
  render(view());
  const anchor=(await screen.findByText('CURRENT PAGE 12')).closest<HTMLElement>('[data-find-id]')!;
  const area=anchor.closest<HTMLElement>('[data-thread-history]')!;
  Object.defineProperties(area,{clientHeight:{value:400},scrollHeight:{value:2600}});
  area.scrollTop=605;
  area.querySelectorAll<HTMLElement>('[data-find-id]').forEach((node,index)=>{
   node.getBoundingClientRect=()=>{
    const top=index*50-area.scrollTop+(index>5&&screen.queryByText('LATE INSERT')?62:0);
    return {top,bottom:top+50} as DOMRect;
   };
  });
  const top=anchor.getBoundingClientRect().top;
  await act(async()=>h.insert({new:{...page()[5],id:'insert',created_at:'2026-10-18T00:00:05.000001Z',content:'LATE INSERT'}}));
  expect(screen.getByText('LATE INSERT')).toBeInTheDocument();
  expect(anchor.getBoundingClientRect().top).toBe(top);
  expect(screen.queryByText('directChat.newMessages')).toBeNull();
 });
 it('orders delayed live inserts by server microseconds and id, even during pagination',async()=>{
  const normal=h.read.getMockImplementation()!,older=deferred();
  h.read.mockImplementation((table,f)=>table!=='chat_group_messages'?normal(table,f):
    f.before_created_at?older.promise:{data:page().reverse(),error:null});
  render(view());await screen.findByText('CURRENT PAGE 1');
  fireEvent.click(screen.getByRole('button',{name:'directChat.older'}));
  await waitFor(()=>expect(h.read.mock.calls.some(([,f])=>f.before_created_at)).toBe(true));
  const rows=['C','A','B'].map((tag,i)=>({...page()[0],id:'live-'+tag,content:'LIVE '+tag,
    created_at:'2026-10-18T00:01:00.00000'+(i===1?'1':'2')+'Z'}));
  for(const row of [...rows,rows[1]])await act(async()=>h.insert({new:row}));
  await act(async()=>older.resolve({data:[{...page()[0],id:'old',content:'OLDER',created_at:'2026-10-17T12:00:00Z'}],error:null}));
  await screen.findByText('OLDER');
  expect(screen.getAllByText(/^LIVE /).map(el=>el.textContent)).toEqual(['LIVE A','LIVE B','LIVE C']);
 });
 it('does not let a delayed live replay outside the loaded page skip intervening history',async()=>{
  const normal=h.read.getMockImplementation()!;
  h.read.mockImplementation((table,f)=>table!=='chat_group_messages'?normal(table,f):
    {data:f.before_created_at?[]:page().reverse(),error:null});
  render(view());await screen.findByText('CURRENT PAGE 1');
  await act(async()=>h.insert({new:{...page()[0],id:'stale',content:'OLDER REPLAY',created_at:'2026-10-17T12:00:00Z'}}));
  expect(screen.queryByText('OLDER REPLAY')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'directChat.older'}));
  await waitFor(()=>expect(h.read.mock.calls.some(([,f])=>f.before_created_at===page()[0].created_at)).toBe(true));
 });
 it('does not raise a new message prompt on a duplicate event while reading history', async () => {
  const normal=h.read.getMockImplementation()!;
  h.read.mockImplementation((table,filters)=>table==='chat_group_messages'?{data:page(),error:null}:normal(table,filters));
  render(view());
  const area=(await screen.findByText('CURRENT PAGE 1')).closest<HTMLElement>('[data-thread-history]')!;
  Object.defineProperties(area,{clientHeight:{value:400},scrollHeight:{value:1800}});
  area.scrollTop=500;
  await act(async()=>{await h.insert({new:page()[0]});});
  expect(screen.queryByText('directChat.newMessages')).toBeNull();
  expect(screen.getAllByText('CURRENT PAGE 0')).toHaveLength(1);
  expect(area.scrollTop).toBe(500);
 });
 it('loads every same-timestamp message across a page boundary with stable ID ordering',async()=>{
  const normal=h.read.getMockImplementation()!,stamp='2026-10-18T00:00:00.123456+00:00';
  const rows=Array.from({length:55},(_,n)=>({...page()[0],id:`81100000-0000-4000-8000-${String(55-n).padStart(12,'0')}`,created_at:stamp,content:`TIED MESSAGE ${55-n}`}));
  h.read.mockImplementation((table,filters)=>{
   if(table!=='chat_group_messages')return normal(table,filters);
   const cursor=filters.or?.match(/id\.lt\.([a-f0-9-]+)/)?.[1];
   return {data:filters.before_created_at&&!cursor?[]:rows.filter(m=>!cursor||m.id<cursor).slice(0,50),error:null};
  });
  const mounted=render(view());await screen.findByText('TIED MESSAGE 55');
  fireEvent.scroll(mounted.container.querySelector('[data-thread-history]')!);
  await screen.findByText('TIED MESSAGE 1');
  expect(screen.getAllByText(/^TIED MESSAGE /)).toHaveLength(55);
  const calls=h.read.mock.calls.filter(([table])=>table==='chat_group_messages');
  expect(calls).toHaveLength(2);expect(calls.every(([,f])=>f.order==='created_at,id')).toBe(true);
  expect(calls[1][1].or).toBe(`created_at.lt.${stamp},and(created_at.eq.${stamp},id.lt.${rows[49].id})`);
 });
 it.each(['id','created_at'] as const)('rejects unsafe %s cursor before dispatching raw filters',async(field)=>{
  const normal=h.read.getMockImplementation()!,rows=page();
  rows[49]={...rows[49],[field]:field==='id'?'bad),group_id.neq.foreign':'2026-10-18T00:00:00Z,group_id.neq.foreign'};
  h.read.mockImplementation((table,filters)=>table==='chat_group_messages'?{data:rows,error:null}:normal(table,filters));
  const mounted=render(view());await screen.findByText('CURRENT PAGE 0');
  fireEvent.scroll(mounted.container.querySelector('[data-thread-history]')!);
  await screen.findByRole('button',{name:'directChat.retryOlder'});
  expect(h.read.mock.calls.filter(([table])=>table==='chat_group_messages')).toHaveLength(1);
 });
 it('coalesces overlapping older-page reads and preserves current messages',async()=>{
  const normal=h.read.getMockImplementation()!,older=deferred();
  h.read.mockImplementation((table,filters)=>table==='chat_group_messages'?(filters.before_created_at?older.promise:{data:page(),error:null}):normal(table,filters));
  const mounted=render(view());await screen.findByText('CURRENT PAGE 0');
  const scroll=mounted.container.querySelector('[data-thread-history]')!;
  act(()=>{fireEvent.scroll(scroll);fireEvent.scroll(scroll);});
  await waitFor(()=>expect(h.read.mock.calls.filter(([table,f])=>table==='chat_group_messages'&&f.before_created_at)).toHaveLength(1));
  await act(async()=>older.resolve({data:[{...page()[0],id:'older',content:'OLDER PAGE'}],error:null}));
  expect(screen.getByText('CURRENT PAGE 0')).toBeTruthy();expect(screen.getByText('OLDER PAGE')).toBeTruthy();
 });
 it('stops searching while an old page is pending and never jumps on its late response',async()=>{
  const normal=h.read.getMockImplementation()!,older=deferred();
  const jump=vi.fn();
  Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:jump});
  h.read.mockImplementation((table,filters)=>table==='chat_group_messages'?(filters.before_created_at?older.promise:{data:page(),error:null}):normal(table,filters));
  render(view());await screen.findByText('CURRENT PAGE 0');
  fireEvent.click(screen.getByRole('button',{name:'threadFind.open'}));
  const input=screen.getByRole('searchbox');
  fireEvent.change(input,{target:{value:'archive'}});
  fireEvent.keyDown(input,{key:'Enter'});
  fireEvent.click(await screen.findByText('threadFind.stop'));
  await act(async()=>older.resolve({data:[{...page()[0],id:'older',content:'ARCHIVE MATCH'}],error:null}));
  await screen.findByText('ARCHIVE MATCH');
  expect(document.querySelector('[data-found]')).toBeNull();
  expect(jump).not.toHaveBeenCalled();
  fireEvent.keyDown(input,{key:'Enter'});
  expect(document.querySelector('[data-found]')).toHaveTextContent('ARCHIVE MATCH');
 });
 it('keeps a failed older page retryable instead of marking history exhausted',async()=>{
  const normal=h.read.getMockImplementation()!;let attempts=0;
  h.read.mockImplementation((table,filters)=>table==='chat_group_messages'?(filters.before_created_at
   ?++attempts===1?{data:null,error:{message:'503'}}:{data:[{...page()[0],id:'older',content:'RECOVERED OLDER'}],error:null}
   :{data:page(),error:null}):normal(table,filters));
  const mounted=render(view());await screen.findByText('CURRENT PAGE 0');fireEvent.scroll(mounted.container.querySelector('[data-thread-history]')!);
  const retry=await screen.findByRole('button',{name:'directChat.retryOlder'});
  expect(screen.getByText('CURRENT PAGE 0')).toBeTruthy();fireEvent.click(retry);
  await screen.findByText('RECOVERED OLDER');expect(attempts).toBe(2);
 });
 it('does not append an old group page after the actor/group scope changes',async()=>{
  const normal=h.read.getMockImplementation()!,older=deferred();
  h.read.mockImplementation((table,filters)=>table==='chat_group_messages'&&filters.group_id==='g-a'
   ?filters.before_created_at?older.promise:{data:page(),error:null}:normal(table,filters));
  const mounted=render(view());await screen.findByText('CURRENT PAGE 0');fireEvent.scroll(mounted.container.querySelector('[data-thread-history]')!);
  await waitFor(()=>expect(h.read.mock.calls.some(([,f])=>f.before_created_at)).toBe(true));
  h.group='g-b';mounted.rerender(view());await screen.findByText('PRIVATE GROUP MESSAGE');
  await act(async()=>older.resolve({data:[{...page()[0],id:'private-old',content:'LATE PRIVATE OLD GROUP'}],error:null}));
  expect(screen.queryByText('LATE PRIVATE OLD GROUP')).toBeNull();expect(screen.getByText('PRIVATE GROUP MESSAGE')).toBeTruthy();
 });
 it.each(['null','wrong-group','throw'])('retains current messages and offers recovery for %s older-page response',async(mode)=>{
  const normal=h.read.getMockImplementation()!;
  h.read.mockImplementation((table,filters)=>table==='chat_group_messages'?(filters.before_created_at
   ?mode==='throw'?Promise.reject(new TypeError('read failed')):{data:mode==='null'?null:[{...page()[0],group_id:'g-foreign',content:'FOREIGN MESSAGE'}],error:null}
   :{data:page(),error:null}):normal(table,filters));
  const mounted=render(view());await screen.findByText('CURRENT PAGE 0');fireEvent.scroll(mounted.container.querySelector('[data-thread-history]')!);
  await screen.findByRole('button',{name:'directChat.retryOlder'});
  expect(screen.getByText('CURRENT PAGE 0')).toBeTruthy();expect(screen.queryByText('FOREIGN MESSAGE')).toBeNull();
 });
 it('bounds a hung older read without accepting its late response or duplicating reads',async()=>{
  const normal=h.read.getMockImplementation()!,older=deferred();let attempts=0;
  h.read.mockImplementation((table,filters)=>table==='chat_group_messages'?(filters.before_created_at
   ?(++attempts,older.promise):{data:page(),error:null}):normal(table,filters));
  const mounted=render(view());await screen.findByText('CURRENT PAGE 0');vi.useFakeTimers();
  act(()=>{fireEvent.scroll(mounted.container.querySelector('[data-thread-history]')!);});
  await act(async()=>{await vi.advanceTimersByTimeAsync(20001);});
  expect(screen.getByRole('button',{name:'directChat.retryOlder'})).toBeTruthy();expect(attempts).toBe(1);
  fireEvent.scroll(mounted.container.querySelector('[data-thread-history]')!);expect(attempts).toBe(1);
  await act(async()=>older.resolve({data:[{...page()[0],id:'late',content:'LATE TIMED OUT PAGE'}],error:null}));
  expect(screen.queryByText('LATE TIMED OUT PAGE')).toBeNull();expect(screen.getByText('CURRENT PAGE 0')).toBeTruthy();
 });
 it.each([true,false])('accepts only an exact owner-delete server outcome; valid=%s',async(valid)=>{
  const normal=h.read.getMockImplementation()!;
  h.read.mockImplementation((table,filters)=>{const result=normal(table,filters);return table==='chat_groups'?{...result,data:{...result.data,created_by:'a'}}:result;});
  h.rpc.mockResolvedValue({data:valid?{ok:true,outcome:'deleted',groupId:'g-a',deletedAt:'2026-10-18T00:00:00Z'}:{ok:true},error:null});
  render(view());await screen.findByText('PRIVATE GROUP MESSAGE');
  fireEvent.click(screen.getByTitle('groupChat.chat.deleteTitle'));
  await waitFor(()=>expect(h.rpc).toHaveBeenCalledWith('soft_delete_chat_group_v1',{p_group_id:'g-a'}));
  if(valid)await waitFor(()=>expect(h.nav).toHaveBeenCalledWith('/inbox'));
  else {await waitFor(()=>expect(h.error).toHaveBeenCalledWith('groupPaging.deleteUnconfirmed'));expect(h.nav).not.toHaveBeenCalled();}
 });
 for(const change of ['actor','group'] as const)it(`clears old private messages and draft immediately on ${change} change`,async()=>{
  const mounted=render(view());await screen.findByText('PRIVATE GROUP MESSAGE');
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'PRIVATE GROUP DRAFT'}});
  h.read.mockImplementation(()=>new Promise(()=>{}));h[change]=change==='actor'?'b':'g-b';mounted.rerender(view());
  expect(screen.queryByText('PRIVATE GROUP MESSAGE')).toBeNull();expect(screen.queryByDisplayValue('PRIVATE GROUP DRAFT')).toBeNull();
 });
 it('does not mark an old group read after its delayed membership response',async()=>{
  const delayed=deferred(),normal=h.read.getMockImplementation()!;
  h.read.mockImplementation((table,filters)=>table==='chat_group_members'&&filters.group_id==='g-a'?delayed.promise:normal(table,filters));
  const mounted=render(view());await waitFor(()=>expect(h.read).toHaveBeenCalledWith('chat_group_members',{group_id:'g-a'}));
  h.group='g-b';mounted.rerender(view());await screen.findByText('PRIVATE GROUP MESSAGE');h.write.mockClear();
  await act(async()=>delayed.resolve({data:[{user_id:'a'}],error:null}));
  expect(h.write.mock.calls.some(([table,,filters])=>table==='chat_group_members'&&filters.group_id==='g-a')).toBe(false);
 });
 it('treats network failure as a retryable error, not forbidden',async()=>{
  h.read.mockResolvedValueOnce({data:null,error:{message:'503 LOCAL'}});render(view());
  expect(await screen.findByRole('alert')).toBeTruthy();expect(screen.queryByText('groupChat.chat.forbidden')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'groupPaging.retryRoom'}));await screen.findByText('PRIVATE GROUP MESSAGE');
 });
 it('does not show message read failure as an empty group',async()=>{
  const normal=h.read.getMockImplementation()!;h.read.mockImplementation((table,filters)=>table==='chat_group_messages'?{data:null,error:{message:'503 LOCAL'}}:normal(table,filters));
  render(view());await screen.findByRole('alert');expect(screen.queryByText('groupChat.chat.emptyTitle')).toBeNull();
 });
 it('keeps a successful non-member response forbidden and does not load messages',async()=>{
  const normal=h.read.getMockImplementation()!;
  h.read.mockImplementation((table,filters)=>table==='chat_group_members'?{data:[{user_id:'someone-else'}],error:null}:normal(table,filters));
  render(view());await screen.findByText('groupChat.chat.forbidden');
  expect(h.read.mock.calls.some(([table])=>table==='chat_group_messages')).toBe(false);
  expect(h.write).not.toHaveBeenCalled();
 });
 it('does not revive the first A scope after A→B→A membership reads',async()=>{
  const delayed=deferred(),normal=h.read.getMockImplementation()!;let reads=0;
  h.read.mockImplementation((table,filters)=>table==='chat_group_members'&&filters.group_id==='g-a'&&++reads===1?delayed.promise:normal(table,filters));
  const mounted=render(view());await waitFor(()=>expect(h.read).toHaveBeenCalledWith('chat_group_members',{group_id:'g-a'}));
  h.group='g-b';mounted.rerender(view());await screen.findByText('PRIVATE GROUP MESSAGE');
  h.group='g-a';mounted.rerender(view());await screen.findByText('PRIVATE GROUP MESSAGE');h.write.mockClear();
  await act(async()=>delayed.resolve({data:[],error:null}));
  expect(screen.queryByText('groupChat.chat.forbidden')).toBeNull();expect(h.write).not.toHaveBeenCalled();
 });
 it('does not send while membership is still being verified',async()=>{
  const delayed=deferred(),normal=h.read.getMockImplementation()!;
  h.read.mockImplementation((table,filters)=>table==='chat_group_members'?delayed.promise:normal(table,filters));
  render(view());await waitFor(()=>expect(h.read).toHaveBeenCalledWith('chat_group_members',{group_id:'g-a'}));
  const input=screen.getByRole('textbox');expect(input).toBeDisabled();
  fireEvent.change(input,{target:{value:'UNVERIFIED'}});fireEvent.keyDown(input,{key:'Enter'});
  expect(h.write.mock.calls.filter(([,action])=>action==='insert')).toHaveLength(0);
 });
 it('restores a reply draft in the same conversation and keeps cancellation after leaving',async()=>{
  const id='21000000-0000-4000-8000-000000000035';
  const previous=FEATURES.chatReplies;
  Object.assign(FEATURES,{chatReplies:true});
  try {
    const normal=h.read.getMockImplementation()!; h.read.mockImplementation((table,filters)=>table==='chat_group_messages'?{data:[{id,group_id:h.group,sender_id:'peer',content:'Private question',created_at:new Date().toISOString()}]}:normal(table,filters));
    h.write.mockImplementation((table,op,filters,row)=>({data:{...row,created_at:new Date().toISOString(),deleted_at:null},error:null}));
    const first=render(view());
    await screen.findByText('Private question');
    fireEvent.click(screen.getByRole('button',{name:'chatReply.reply'}));
    fireEvent.change(screen.getByRole('textbox'),{target:{value:'Unsent answer'}});
    first.unmount();
    const second=render(view());
    expect(await screen.findByRole('textbox')).toHaveValue('Unsent answer');
    expect(screen.getByRole('button',{name:'chatReply.reply'})).toHaveAttribute('aria-pressed','true');
    fireEvent.click(screen.getByRole('button',{name:'chatReply.cancel'}));
    second.unmount();
    render(view());
    expect(await screen.findByRole('textbox')).toHaveValue('Unsent answer');
    expect(screen.queryByText('chatReply.replying')).toBeNull();
    expect(JSON.stringify([localStorage,sessionStorage])).not.toContain('Unsent answer');
  }finally{Object.assign(FEATURES,{chatReplies:previous});}
 });
 it('sends a same-thread reply by id only and clears its preview on success',async()=>{
  const id='21000000-0000-4000-8000-000000000035';
  const previous=FEATURES.chatReplies;
  Object.assign(FEATURES,{chatReplies:true});
  try {
    const normal=h.read.getMockImplementation()!; h.read.mockImplementation((table,filters)=>table==='chat_group_messages'?{data:[{id,group_id:h.group,sender_id:'peer',content:'Private question',created_at:new Date().toISOString()}]}:normal(table,filters));
    h.write.mockImplementation((table,op,filters,row)=>({data:{...row,created_at:new Date().toISOString(),deleted_at:null},error:null}));
    render(view());
    await screen.findByText('Private question');
    fireEvent.click(screen.getByRole('button',{name:'chatReply.reply'}));
    const input=screen.getByRole('textbox');
    expect(input).toHaveFocus();
    fireEvent.change(input,{target:{value:'My answer'}});
    fireEvent.keyDown(input,{key:'Enter'});
    await waitFor(()=>expect(input).toHaveValue(''));
    expect(screen.queryByText('chatReply.replying')).toBeNull();
    const rows=h.write.mock.calls.filter(([table,op])=>table==='chat_group_messages'&&op==='insert');
    expect(rows).toHaveLength(1);
    expect(rows[0][3]).toMatchObject({content:'My answer',reply_to_id:id});
    expect(JSON.stringify(rows)).not.toContain('Private question');
  }finally{Object.assign(FEATURES,{chatReplies:previous});}
 });
 it('coalesces same-tick Enter sends rather than inserting the message twice',async()=>{
  render(view());await screen.findByText('PRIVATE GROUP MESSAGE');
  const input=screen.getByRole('textbox');fireEvent.change(input,{target:{value:'HELLO TEST'}});
  const delayed=deferred();h.write.mockImplementation((_,action)=>action==='insert'?delayed.promise:{data:null,error:null});
  act(()=>{fireEvent.keyDown(input,{key:'Enter'});fireEvent.keyDown(input,{key:'Enter'});});
  await waitFor(()=>expect(h.write.mock.calls.filter(([,action])=>action==='insert')).toHaveLength(1));
  await act(async()=>delayed.resolve({data:null,error:null}));
 });
 it('keeps the draft and releases sending after a rejected insert',async()=>{
  render(view());await screen.findByText('PRIVATE GROUP MESSAGE');
  h.write.mockImplementation((_,action)=>action==='insert'?Promise.reject(new TypeError('network')):{data:null,error:null});
  const input=screen.getByRole('textbox');fireEvent.change(input,{target:{value:'UNCONFIRMED TEST'}});fireEvent.keyDown(input,{key:'Enter'});
  await waitFor(()=>expect(h.error).toHaveBeenCalledWith('threadActions.unconfirmed'));
  expect(input).toHaveValue('UNCONFIRMED TEST');expect(input).toBeEnabled();
 });
  it('unlocks a stalled private upload without publishing its late result',async()=>{

    const mounted=render(view());
    await screen.findByText('PRIVATE GROUP MESSAGE');
    let finish!:(result:{error:null})=>void;
    h.upload.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));
    const input=mounted.container.querySelector('input[type=file]')!;
    const control=screen.getByRole('textbox');
    vi.useFakeTimers();
    try {
      fireEvent.change(input,{target:{files:[new File(['TEST'],'test.txt',{type:'text/plain'})]}});
      fireEvent.keyDown(control,{key:'Enter'});
      await act(async()=>{await vi.waitFor(()=>expect(h.upload).toHaveBeenCalledOnce());});
      expect(control).toBeDisabled();
      await act(async()=>{await vi.advanceTimersByTimeAsync(90001);});
      expect(control).toBeEnabled();
      await act(async()=>finish({error:null}));
      expect(h.write.mock.calls.filter(([,op])=>op==='insert')).toHaveLength(0);
      expect(h.upload).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
 it('does not insert an attachment into the old group after an actor switch during upload',async()=>{
  const mounted=render(view());await screen.findByText('PRIVATE GROUP MESSAGE');
  const delayed=deferred();h.upload.mockReturnValue(delayed.promise);
  const file=mounted.container.querySelector('input[type="file"]')!;
  fireEvent.change(file,{target:{files:[new File(['TEST'],'test.txt',{type:'text/plain'})]}});
  fireEvent.keyDown(screen.getByRole('textbox'),{key:'Enter'});await waitFor(()=>expect(h.upload).toHaveBeenCalledOnce());
  h.actor='b';mounted.rerender(view());await screen.findByText('PRIVATE GROUP MESSAGE');h.write.mockClear();
  await act(async()=>delayed.resolve({error:null}));
  expect(h.write.mock.calls.filter(([,action])=>action==='insert')).toHaveLength(0);
 });
 it('stores a stable private object reference instead of a public/signed attachment URL',async()=>{
  const mounted=render(view());await screen.findByText('PRIVATE GROUP MESSAGE');
  h.upload.mockResolvedValueOnce({error:null});
  fireEvent.change(mounted.container.querySelector('input[type=file]')!,{target:{files:[new File(['TEST'],'test.txt',{type:'text/plain'})]}});
  fireEvent.keyDown(screen.getByRole('textbox'),{key:'Enter'});
  await waitFor(()=>expect(h.write.mock.calls.filter(([table,action])=>table==='chat_group_messages'&&action==='insert')).toHaveLength(1));
  const payload=h.write.mock.calls.find(([table,action])=>table==='chat_group_messages'&&action==='insert')![3];
  expect(payload.attachment_url).toBe(`private-chat:v1:${h.upload.mock.calls[0][0]}`);
  expect(payload.attachment_url).toMatch(/^private-chat:v1:a\/groups\/g-a\/[a-f0-9-]{36}\.txt$/);
 });
});

  it('keeps the draft while choosing IME candidates or holding Enter', async () => {
    render(view());
    const field=await screen.findByRole('textbox');
    fireEvent.change(field,{target:{value:'予約'}});
    for (const key of [{isComposing:true}, {keyCode:229}, {repeat:true}]) {
      fireEvent.keyDown(field,{key:'Enter',...key});
      expect(field).toBeEnabled();
      expect(field).toHaveValue('予約');
    }
    expect(h.write.mock.calls.filter(([,op])=>op==='insert')).toHaveLength(0);
  });

it('keeps unsent text only within the same group and login, and ignores composition Enter', async () => {
  const mounted = render(view());
  const input = await screen.findByRole('textbox');
  fireEvent.change(input, {target:{value:'hẹn ở sảnh'}});
  fireEvent.keyDown(input, {key:'Enter', isComposing:true});
  expect(h.write).not.toHaveBeenCalled();
  h.group = 'g-b';
  mounted.rerender(view());
  expect(await screen.findByRole('textbox')).toHaveValue('');
  h.group = 'g-a';
  mounted.rerender(view());
  expect(await screen.findByRole('textbox')).toHaveValue('hẹn ở sảnh');
  h.session = {access_token:'another'};
  mounted.rerender(view());
  expect(await screen.findByRole('textbox')).toHaveValue('');
});

it('advances only the active member to the visible server timestamp', async () => {
  let visible!: (value:boolean)=>void;
  vi.stubGlobal('IntersectionObserver', class {
    constructor(notify:(entries:{isIntersecting:boolean;intersectionRatio:number}[])=>void) {
      visible = value=>notify([{isIntersecting:value,intersectionRatio:value?1:0}]);
    }
    observe() {}
    disconnect() {}
  });
  const mounted = render(view());
  await screen.findByText('PRIVATE GROUP MESSAGE');
  const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  try {
    visible(true);
    expect(h.write).not.toHaveBeenCalled();
    visible(false);
    state.mockReturnValue('visible');
    await act(async()=>{ document.dispatchEvent(new Event('visibilitychange')); });
    expect(h.write).not.toHaveBeenCalled();
    visible(true);
    visible(true);
    await waitFor(()=>expect(h.write).toHaveBeenCalledOnce());
    const time = '2026-10-18T00:00:00Z';
    expect(h.write).toHaveBeenCalledWith('chat_group_members','update',
      {group_id:'g-a',user_id:'a',before_last_read_at:time},{last_read_at:time});
    mounted.unmount();
    visible(true);
    expect(h.write).toHaveBeenCalledOnce();
  } finally { state.mockRestore(); }
});

it('checks a lost receipt across remounts, rejecting another group without inserting twice', async () => {
  const first = render(view());
  const input = await screen.findByRole('textbox');
  h.write.mockRejectedValue(new TypeError('offline'));
  fireEvent.change(input,{target:{value:'PRIVATE RETRY'}});
  fireEvent.keyDown(input,{key:'Enter'});
  await waitFor(()=>expect(h.error).toHaveBeenCalledWith('threadActions.unconfirmed'));
  expect(JSON.stringify(sessionStorage)).not.toContain('PRIVATE RETRY');
  const sent = h.write.mock.calls[0][3];
  const read = h.read.getMockImplementation()!;
  let group = 'g-b';
  h.read.mockImplementation((table,filters)=>table==='chat_group_messages' && filters.id
    ? {data:{...sent,group_id:group,created_at:'2026-10-18T00:02:00Z'},error:null} : read(table,filters));
  first.unmount();
  render(view());
  const check = await screen.findByText('threadActions.check');
  fireEvent.click(check);
  await waitFor(()=>expect(h.error).toHaveBeenCalledTimes(2));
  expect(sessionStorage.length).toBe(1);
  group = 'g-a';
  fireEvent.click(check);
  await waitFor(()=>expect(sessionStorage.length).toBe(0));
  expect(h.write).toHaveBeenCalledOnce();
  expect(h.read).toHaveBeenCalledWith('chat_group_messages',{id:sent.id,sender_id:'a',group_id:'g-a'});
  expect(screen.getByRole('textbox')).toHaveValue('');
});

it('uses the original message UUID after an absent receipt and rejects changed text', async () => {
  render(view());
  const input = await screen.findByRole('textbox');
  const read = h.read.getMockImplementation()!;
  h.read.mockImplementation((table,filters)=>table==='chat_group_messages' && filters.id
    ? {data:null,error:null} : read(table,filters));
  h.write.mockRejectedValueOnce(new TypeError('offline')).mockImplementation((_,__,___,payload)=>({
    data:{...payload,created_at:'2026-10-18T00:02:00Z'},error:null}));
  const send = (value:string) => {
    fireEvent.change(input,{target:{value}});
    fireEvent.keyDown(input,{key:'Enter'});
  };
  send('ONE');
  await waitFor(()=>expect(h.error).toHaveBeenCalledWith('threadActions.unconfirmed'));
  fireEvent.click(screen.getByText('threadActions.check'));
  await screen.findByText('threadActions.missing');
  send('TWO');
  await waitFor(()=>expect(h.error).toHaveBeenCalledWith('threadActions.missing'));
  expect(h.write).toHaveBeenCalledOnce();
  send('ONE');
  await waitFor(()=>expect(sessionStorage.length).toBe(0));
  expect(h.write).toHaveBeenCalledTimes(2);
  expect(h.write.mock.calls[1][3]).toEqual(h.write.mock.calls[0][3]);
});

it('does not reupload a private attachment on a missing receipt retry', async () => {
  h.upload.mockResolvedValue({error:null});
  const mounted = render(view());
  const input = await screen.findByRole('textbox');
  const read = h.read.getMockImplementation()!;
  h.read.mockImplementation((table,filters)=>table==='chat_group_messages' && filters.id
    ? {data:null,error:null} : read(table,filters));
  h.write.mockRejectedValueOnce(new TypeError('offline')).mockImplementation((_,__,___,payload)=>({
    data:{...payload,created_at:'2026-10-18T00:02:00Z'},error:null}));
  fireEvent.change(mounted.container.querySelector('input[type=file]')!, {
    target:{files:[new File(['TEST'],'private-file.txt',{type:'text/plain'})]}});
  fireEvent.keyDown(input,{key:'Enter'});
  const check=await screen.findByText('threadActions.check');
  expect(check.closest('[role="status"]')).toHaveTextContent('private-file.txt');
  expect(screen.queryByLabelText('threadActions.removeFile')).toBeNull();
  fireEvent.click(check);
  expect(JSON.stringify(sessionStorage)).not.toMatch(/private-file|private-chat/);
  await screen.findByText('threadActions.retryFile');
  fireEvent.keyDown(input,{key:'Enter'});
  await waitFor(()=>expect(sessionStorage.length).toBe(0));
  expect(h.upload).toHaveBeenCalledOnce();
  expect(h.write).toHaveBeenCalledTimes(2);
  expect(h.write.mock.calls[0][3]).toEqual(h.write.mock.calls[1][3]);
});

it.each(['same','session','actor','group','cancel','revoked'] as const)('isolates uploaded file retries after returning to the thread (%s)', async change => {
  h.upload.mockResolvedValue({error:null});
  const mounted = render(view());
  const input = await screen.findByRole('textbox');
  const read = h.read.getMockImplementation()!;
  h.read.mockImplementation((table,filters)=>table==='chat_group_messages' && filters.id
    ? {data:null,error:null} : read(table,filters));
  h.write.mockRejectedValueOnce(new TypeError('offline')).mockImplementation((_,__,___,payload)=>({
    data:{...payload,created_at:'2026-10-18T00:02:00Z'},error:null}));
  fireEvent.change(mounted.container.querySelector('input[type=file]')!, {
    target:{files:[new File(['TEST'],'private-return.txt',{type:'text/plain'})]}});
  fireEvent.keyDown(input,{key:'Enter'});
  await screen.findByText('threadActions.check');
  mounted.unmount();
  if(change==='session') h.session.access_token='session-b';
  if(change==='group') h.group='g-b';
  if(change==='actor') h.actor='b';
  const returned=render(view());
  await screen.findByRole('textbox');
  expect(JSON.stringify(sessionStorage)).not.toMatch(/private-return|private-chat/);
  expect(h.write).toHaveBeenCalledTimes(1);
  if(change==='group'||change==='actor'||change==='session'){
    expect(screen.queryByText('private-return.txt')).toBeNull();
    return;
  }
  expect(await screen.findByText('private-return.txt')).toBeVisible();
  const send=screen.getByRole('button',{name:'threadActions.send'});
  expect(send).toBeDisabled();
  fireEvent.click(screen.getByText('threadActions.check'));
  await screen.findByText('threadActions.retryFile');
  if(change==='revoked'){
    h.read.mockImplementation((table,filters)=>table==='chat_group_members'?{data:[]}:read(table,filters));
    await act(async()=>{h.members();});
    await screen.findByText('groupChat.chat.forbidden');
    expect(screen.queryByText('private-return.txt')).toBeNull();
    returned.unmount();
    h.read.mockImplementation(read);
    render(view());
    await screen.findByText('threadActions.check');
    expect(screen.queryByText('private-return.txt')).toBeNull();
    expect(h.write).toHaveBeenCalledTimes(1);
    return;
  }
  if(change==='cancel'){
    const confirm=vi.spyOn(window,'confirm').mockReturnValue(true);
    try { fireEvent.click(screen.getByText('threadActions.cancel')); } finally { confirm.mockRestore(); }
    expect(screen.queryByText('private-return.txt')).toBeNull();
    returned.unmount();
    render(view());
    await screen.findByRole('textbox');
    expect(screen.queryByText('private-return.txt')).toBeNull();
    expect(h.write).toHaveBeenCalledTimes(1);
    return;
  }
  fireEvent.click(send);
  await waitFor(()=>expect(sessionStorage.length).toBe(0));
  expect(h.upload).toHaveBeenCalledOnce();
  expect(h.write).toHaveBeenCalledTimes(2);
  expect(h.write.mock.calls[0][3]).toEqual(h.write.mock.calls[1][3]);
  expect(screen.queryByText('private-return.txt')).toBeNull();
});

it('observes the incoming timestamp even when another device has already replied',async()=>{
  const normal=h.read.getMockImplementation()!;
  const time='2026-10-18T00:00:00Z';
  h.read.mockImplementation((table,filters)=>table!=='chat_group_messages'?normal(table,filters):{data:[
    {id:'reply',group_id:'g-a',sender_id:'a',content:'My reply',created_at:'2026-10-18T00:01:00Z'},
    {id:'incoming',group_id:'g-a',sender_id:'peer',content:'Peer question',created_at:time},
  ]});
  let notify!: (entries:{isIntersecting:boolean;intersectionRatio:number}[])=>void;
  let target:Element|undefined;
  vi.stubGlobal('IntersectionObserver',class {
    constructor(callback:typeof notify){notify=callback;}
    observe(node:Element){target=node;}
    disconnect(){}
  });
  render(view());
  await screen.findByText('My reply');
  expect(target?.closest('[data-find-id]')).toHaveAttribute('data-find-id','incoming');
  for (const intersectionRatio of [0,0.01,0.49]) {
    await act(async()=>notify([{isIntersecting:true,intersectionRatio}]));
    expect(h.write).not.toHaveBeenCalled();
  }
  notify([{isIntersecting:false,intersectionRatio:0}]);
  expect(h.write).not.toHaveBeenCalled();
  notify([{isIntersecting:true,intersectionRatio:1},{isIntersecting:false,intersectionRatio:0}]);
  expect(h.write).not.toHaveBeenCalled();
  notify([{isIntersecting:true,intersectionRatio:1}]);
  await waitFor(()=>expect(h.write).toHaveBeenCalledWith('chat_group_members','update',
    {group_id:'g-a',user_id:'a',before_last_read_at:time},{last_read_at:time}));
  expect(h.write).toHaveBeenCalledOnce();
});

it.each(['retry','denied','invalid','offscreen','unmounted'] as const)('handles a failed visible read receipt on %s',async mode=>{
  let notify!: (entries:{isIntersecting:boolean;intersectionRatio:number}[])=>void;
  vi.stubGlobal('IntersectionObserver',class {
    constructor(cb:typeof notify){notify=cb;}
    observe(){}
    disconnect(){}
  });
  try {
    const page=render(view());
    await waitFor(()=>expect(notify).toBeTypeOf('function'));
    vi.useFakeTimers();
    h.write.mockResolvedValueOnce({status:mode==='invalid'?400:503,error:{code:mode==='denied'?'42501':'read_error'}})
      .mockResolvedValue({error:null});
    const show=(ratio:number)=>notify([{isIntersecting:ratio>0,intersectionRatio:ratio}]);
    await act(async()=>show(1));
    expect(h.write).toHaveBeenCalledOnce();
    if(mode==='offscreen')show(0);
    if(mode==='unmounted')page.unmount();
    await act(async()=>vi.advanceTimersByTimeAsync(16000).then(()=>{}));
    expect(h.write).toHaveBeenCalledTimes(mode==='retry'?2:1);
    if(mode==='retry')expect(h.write.mock.calls[1]).toEqual(h.write.mock.calls[0]);
  } finally {vi.useRealTimers();vi.unstubAllGlobals();}
});

it('waits for the incoming photo itself before observing a read receipt',async()=>{
  const normal=h.read.getMockImplementation()!;
  const time='2026-10-18T00:00:00Z';
  h.read.mockImplementation((table,filters)=>table!=='chat_group_messages'?normal(table,filters):{data:[
    {id:'incoming-photo',sender_id:'peer',created_at:time,group_id:'g-a',attachment_type:'image',attachment_url:'https://test.invalid/demo.jpg',content:null},
  ]});
  const observe=vi.fn();
  let notify!:(rows:{isIntersecting:boolean;intersectionRatio:number}[])=>void;
  vi.stubGlobal('IntersectionObserver',class {
    constructor(cb:typeof notify){notify=cb}
    observe=observe; disconnect(){}
  });
  try {
    render(view());
    const image=await waitFor(()=>{
      const node=document.querySelector<HTMLImageElement>('[data-find-id="incoming-photo"] img');
      expect(node).toBeTruthy();return node!;
    });
    expect(observe).not.toHaveBeenCalled();
    fireEvent.load(image);
    await waitFor(()=>expect(observe).toHaveBeenCalledWith(image));
    notify([{isIntersecting:true,intersectionRatio:0.01}]);
    expect(h.write).not.toHaveBeenCalled();
    notify([{isIntersecting:true,intersectionRatio:0.8}]);
    await waitFor(()=>expect(h.write).toHaveBeenCalledOnce());
  }finally{vi.unstubAllGlobals()}
});
