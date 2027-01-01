import {InboxDraft} from '@/components/groups/InboxDraft';
import {retainDirectTextIntent,settleDirectTextIntent} from '@/lib/directTextIntent';
import {renderHook} from '@testing-library/react';
import {useThreadDraft,useThreadScreen} from '@/hooks/useThreadScreen';
import {sessionReadEpoch} from '@/lib/sessionReadEpoch';
import { FEATURES } from '@/lib/featureFlags';
import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {ReactNode} from 'react';
const h=vi.hoisted(()=>({user:{id:'actor-a'} as {id:string}|null,session:{access_token:'test-a'},admin:false,support:vi.fn(),write:vi.fn(),read:vi.fn(),search:vi.fn(),signals:[] as AbortSignal[],dmRefresh:()=>{},dmStatus:(_status:string)=>{},unread:{perChat:{},error:null as string|null,refresh:vi.fn()}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:h.user,session:h.session,loading:false,isAdmin:h.admin,isClubAdmin:false})}));
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string)=>key})}));
vi.mock('@/hooks/useUnreadChats',()=>({useUnreadChats:()=>h.unread}));
vi.mock('@/components/groups/GroupList',()=>({GroupList:()=>null}));
vi.mock('@/components/ui/tabs',()=>({
 Tabs:({children,defaultValue,value,onValueChange}:{children:ReactNode;defaultValue?:string;value?:string;onValueChange?:(v:string)=>void})=><div data-selected={value??defaultValue}>{onValueChange&&<button onClick={()=>onValueChange('bookings')}>Open booking tab</button>}{onValueChange&&<button onClick={()=>onValueChange('work')}>Open work tab</button>}{children}</div>,
 TabsContent:({children}:{children:ReactNode})=><div>{children}</div>,
 TabsList:({children}:{children:ReactNode})=><div>{children}</div>,
 TabsTrigger:({children}:{children:ReactNode})=><span>{children}</span>,
}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{
 rpc:h.support,from:(table:string)=>{let search:string|null=null,writing=false;const filters:unknown[]=[];const q={select:()=>q,order:()=>q,in:()=>q,or:()=>q,limit:()=>q,neq:()=>q,
  update:(payload:unknown)=>{writing=true;filters.push(payload);return q;},eq:(column:string,value:unknown)=>{filters.push([column,value]);return q;},maybeSingle:()=>q,
  ilike:(_column:string,value:string)=>{search=value;return q;},abortSignal:(signal:AbortSignal)=>{h.signals.push(signal);return q;},
  then:(resolve:(v:unknown)=>unknown,reject:(e:unknown)=>unknown)=>Promise.resolve(writing?h.write(table,filters):search===null?h.read(table):h.search(search)).then(resolve,reject)};return q;},
 channel:(name:string)=>{const c={on:(_event:unknown,_filter:unknown,callback:()=>void)=>{if(name==='dm-inbox')h.dmRefresh=callback;return c;},subscribe:(onStatus:(status:string)=>void)=>{if(name==="dm-inbox")h.dmStatus=onStatus;return c}};return c;},removeChannel:vi.fn(),
}}));
import ChatInbox from './ChatInbox';
const booking={id:'booking-a',player_id:'actor-a',tournament_id:'tour-a',club_id:'club-a',status:'open',updated_at:'2026-10-19T00:00:00Z',archived_at:null};
function packet(table:string){return{data:table==='booking_chats'?[booking]:table==='direct_chats'?[{id:'dm-a',user_a:'actor-a',user_b:'friend-a',last_message_at:'2026-10-19T00:00:00Z'}]:table==='profiles'?[{user_id:'friend-a',display_name:'PRIVATE FRIEND'}]:table==='chat_messages'?[{chat_id:'booking-a',content:'PRIVATE BOOKING',kind:'text'}]:table==='direct_messages'?[{chat_id:'dm-a',sender_id:'friend-a',content:'PRIVATE DM',kind:'text'}]:[],error:null};}
function deferred(){let resolve!:(v:unknown)=>void;const promise=new Promise(r=>{resolve=r;});return{promise,resolve};}
const view=()=> <MemoryRouter><ChatInbox/></MemoryRouter>;
describe('ChatInbox private account incarnation',()=>{
 it('matches unaccented booking queries locally and restores the list on clear',async()=>{
  h.read.mockImplementation((table:string)=>table==='tournaments'?{data:[{id:'tour-a',name:'Đêm Hà Nội'.normalize('NFD')}],error:null}:packet(table));
  render(view());await screen.findByText('PRIVATE BOOKING');
  const input=screen.getByPlaceholderText('chatInbox.searchBookings');
  const reads=h.read.mock.calls.length;
  fireEvent.change(input,{target:{value:'  DEM HA NOI  '}});
  expect(screen.getByText('PRIVATE BOOKING')).toBeInTheDocument();
  fireEvent.change(input,{target:{value:'not there'}});
  expect(screen.queryByText('PRIVATE BOOKING')).toBeNull();
  expect(screen.getAllByText('chatInbox.noBookingMatches').length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole('button',{name:'chatInbox.clearSearch'}));
  expect(input).toHaveFocus();expect(input).toHaveValue('');
  expect(screen.getByText('PRIVATE BOOKING')).toBeInTheDocument();
  expect(h.read).toHaveBeenCalledTimes(reads);expect(h.write).not.toHaveBeenCalled();
 });
 it('keeps IME composition intact and cancels pending directory lookup on Escape',async()=>{
  render(view());await screen.findByText('PRIVATE DM');vi.useFakeTimers();
  const input=screen.getByPlaceholderText('chatInbox.searchUsers');
  fireEvent.change(input,{target:{value:'Alice'}});
  fireEvent.keyDown(input,{key:'Escape',isComposing:true});expect(input).toHaveValue('Alice');
  fireEvent.keyDown(input,{key:'Escape'});expect(input).toHaveValue('');
  await act(async()=>{await vi.advanceTimersByTimeAsync(350);});
  expect(h.search).not.toHaveBeenCalled();
 });
 it('reserves booking titles and counts for the booking tab even for admins',async()=>{
  h.admin=true;
  render(view());
  await screen.findByText('PRIVATE FRIEND');
  expect(screen.getByRole('heading',{level:1})).toHaveTextContent('chatInbox.titleUser');
  expect(screen.queryByText('chatInbox.bookingsCount')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Open booking tab'}));
  expect(screen.getByRole('heading',{level:1})).toHaveTextContent('chatInbox.titleAdmin');
  await screen.findByText('chatInbox.bookingsCount');
 });
 afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});
 beforeEach(()=>{h.user={id:'actor-a'};h.session={access_token:'test-a'};h.admin=false;h.write.mockReset();h.read.mockReset().mockImplementation(packet);h.search.mockReset().mockResolvedValue({data:[],error:null});h.signals=[];h.unread.error=null;h.unread.refresh.mockReset().mockResolvedValue(undefined);});
 it('keeps group drafts separate from DM and suppresses ambiguous sends and blank text',()=>{
  const group=renderHook(()=>useThreadScreen(h.session,'actor-a','group','friend-a',false));
  const rows=<><InboxDraft space="group" id="friend-a"/><InboxDraft space="dm" peer="friend-a" id="dm-a"/></>;
  act(()=>group.result.current.setText('   '));
  expect(render(rows).queryByText('workChat.draft')).toBeNull();
  act(()=>group.result.current.setText('Unsent'));
  const intent={version:1 as const,actorId:'actor-a',chatId:'group:friend-a',messageId:crypto.randomUUID(),contentHash:'a'.repeat(64)};
  retainDirectTextIntent(sessionStorage,intent);
  try{
   const pending=render(rows);
   expect(pending.queryByText('workChat.draft')).toBeNull();
   pending.unmount();
  }finally{settleDirectTextIntent(sessionStorage,intent)}
  const visible=render(rows);
  expect(visible.getAllByText('workChat.draft')).toHaveLength(1);
  expect(document.body).not.toHaveTextContent('Unsent');
 });
 it('marks unsent text without exposing it or replacing the DM preview, and forgets it on session switch',async()=>{
  const d=renderHook(()=>useThreadScreen(h.session,'actor-a','dm','friend-a',false));
  act(()=>d.result.current.setText('secret unsent'));
  d.unmount();
  const mounted=render(view());
  const label=await screen.findByText('workChat.draft');
  expect(label.closest('a')).toHaveAttribute('href','/dm/friend-a');
  expect(label.closest('a')).toHaveTextContent('PRIVATE DM');
  expect(document.body).not.toHaveTextContent('secret unsent');
  h.session={access_token:'next'};
  mounted.rerender(view());
  await screen.findByText('PRIVATE FRIEND');
  expect(screen.queryByText('workChat.draft')).toBeNull();
  expect(h.write).not.toHaveBeenCalled();
 });
 it('requires the matching open booking, admin context and recovery gate for a draft label',async()=>{
  const original=FEATURES.bookingSendRecovery;
  Object.assign(FEATURES,{bookingSendRecovery:true});
  try{
   const key=JSON.stringify([sessionReadEpoch(h.session),'actor-a',false,false,'club-a','tour-a','booking-a','actor-a']);
   const d=renderHook(()=>useThreadDraft(h.session,key));
   act(()=>d.result.current.setText('staff note'));
   d.unmount();
   const first=render(view());
   const label=await screen.findByText('workChat.draft');
   expect(label.closest('a')).toHaveAttribute('href','/chat/tour-a');
   expect(document.body).not.toHaveTextContent('staff note');
   first.unmount();
   for(const [admin,enabled,closed] of [[true,true,false],[false,false,false],[false,true,true]]){
    h.admin=admin;
    Object.assign(FEATURES,{bookingSendRecovery:enabled});
    if(closed)h.read.mockImplementation(table=>table==='booking_chats'?{data:[{...booking,status:'closed'}]}:packet(table));
    const next=render(view());
    await screen.findByText('PRIVATE BOOKING');
    expect(screen.queryByText('workChat.draft')).toBeNull();
    next.unmount();
   }
  }finally{Object.assign(FEATURES,{bookingSendRecovery:original})}
 });
 it('discards cached profiles and bookings when summary access disappears',async()=>{
  const original=FEATURES.chatInboxSummary;
  const latest={kind:'text',content:'Preview',sender_id:'friend-a',created_at:booking.updated_at};
  const row={unread:1,latest};
  try {
   Object.assign(FEATURES,{chatInboxSummary:true});
   Object.assign(h.unread,{spaces:{dm:{'dm-a':row},booking:{'booking-a':row},group:{}}});
   const mounted=render(view());
   await screen.findByText('PRIVATE FRIEND');
   await waitFor(()=>expect(screen.getAllByText(/Preview/)).toHaveLength(2));
   expect(h.read).not.toHaveBeenCalledWith('direct_messages');
   expect(h.read).not.toHaveBeenCalledWith('chat_messages');
   Object.assign(h.unread,{spaces:undefined,error:'Offline'});
   mounted.rerender(view());
   expect(screen.queryByText('chatInbox.noDM')).toBeNull();
   expect(screen.queryByText('chatInbox.noBookings')).toBeNull();
   expect(screen.queryByText(/Preview/)).toBeNull();
   Object.assign(h.unread,{error:null,spaces:{dm:{},booking:{},group:{}}});
   mounted.rerender(view());
   expect(screen.queryByText('PRIVATE FRIEND')).toBeNull();
   expect(screen.queryByText(/Preview/)).toBeNull();
   expect(document.querySelector('a[href^="/chat/"]')).toBeNull();
  } finally {
   Object.assign(FEATURES,{chatInboxSummary:original});
   Reflect.deleteProperty(h.unread,'spaces');
  }
 });
it('separates the service queue, my bookings and existing reception conversations',async()=>{
  const flags={...FEATURES};
  Object.assign(FEATURES,{bookingSupport:true});
  const id='00000000-0000-4000-8000-000000000001';
  h.support.mockReset().mockImplementation(async name=>name==='booking_support_clubs_v1'
    ?{data:[{id,name:'Lotus',owner:false}]}:{data:{club:id,owner:false,agents:[],items:[]}});
  h.read.mockImplementation(table=>table==='booking_chats'?{data:[booking,{...booking,id:'guest',player_id:'friend-a'}],error:null}:packet(table));
  const mounted=render(view());
  try{
    fireEvent.click(screen.getByText('Open booking tab'));
    await screen.findByText('Lotus');
    await screen.findByText('bookingSupport.empty');
    expect(screen.getByRole('heading',{level:1})).toHaveTextContent('bookingSupport.title');
    expect(screen.queryByText('chatInbox.bookingsCount')).toBeNull();
    const bookingLinks=()=>mounted.container.querySelectorAll('a[href^="/chat/"]');
    expect(bookingLinks()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button',{name:'inboxSpaces.myBookings'}));
    expect(screen.getByRole('heading',{level:1})).toHaveTextContent('chatInbox.titleUser');
    expect(bookingLinks()).toHaveLength(1);
    expect(bookingLinks()[0]).toHaveAttribute('href','/chat/tour-a');
    fireEvent.click(screen.getByRole('button',{name:'inboxSpaces.reception'}));
    expect(bookingLinks()).toHaveLength(1);
    expect(bookingLinks()[0]).toHaveAttribute('href','/chat/tour-a?asReceptionist=guest');
    // Losing the last reception thread must never substitute a personal booking.
    h.read.mockImplementation(packet);
    fireEvent(window,new Event('online'));
    await waitFor(()=>expect(mounted.container.querySelector('a[href*="asReceptionist"]')).toBeNull());
    expect(bookingLinks()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button',{name:'inboxSpaces.myBookings'}));
    expect(bookingLinks()[0]).toHaveAttribute('href','/chat/tour-a');
    expect(h.write).not.toHaveBeenCalled();
  }finally{mounted.unmount();Object.assign(FEATURES,flags)}
});
it('leaves a player with no work access directly in their personal bookings',async()=>{
  const flags={...FEATURES};
  Object.assign(FEATURES,{bookingSupport:true});
  h.support.mockReset().mockResolvedValue({data:[]});
  const mounted=render(view());
  try{
    expect(h.support).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Open booking tab'));
    await screen.findByText('PRIVATE BOOKING');
    expect(screen.queryByText('inboxSpaces.reception')).toBeNull();
    expect(screen.queryByText('bookingSupport.title')).toBeNull();
    expect(h.support.mock.calls.every(([name])=>name==='booking_support_clubs_v1')).toBe(true);
  }finally{mounted.unmount();Object.assign(FEATURES,flags)}
});
it('shows an empty personal list when all chats belong to reception',async()=>{
  const flags={...FEATURES};
  Object.assign(FEATURES,{bookingSupport:true});
  h.support.mockReset().mockResolvedValue({data:[]});
  h.read.mockImplementation(table=>table==='booking_chats'?{data:[{...booking,player_id:'friend-a'}],error:null}:packet(table));
  const mounted=render(view());
  try{
    fireEvent.click(screen.getByText('Open booking tab'));
    fireEvent.click(await screen.findByRole('button',{name:'inboxSpaces.myBookings'}));
    expect(screen.getByText('chatInbox.noBookings')).toBeVisible();
    expect(mounted.container.querySelectorAll('a[href^="/chat/"]')).toHaveLength(0);
    expect(h.write).not.toHaveBeenCalled();
  }finally{mounted.unmount();Object.assign(FEATURES,flags)}
});
it('keeps the verified club visible inside a work thread even for matching club names', async () => {
  const flags={...FEATURES};
  Object.assign(FEATURES,{clubTasks:true,workChat:true});
  const first='11111111-1111-4111-8111-111111ABCDEF';
  const second='22222222-2222-4222-8222-222222ABCDEF';
  const roster=[{id:first,name:'Lotus'},{id:second,name:'Lotus'}];
  h.support.mockReset().mockImplementation(async (name,args)=>{
    if(name==='club_task_clubs_v1')return {data:roster};
    if(name==='club_task_board_v1')return {data:{club:args.p_club,owner:false,tasks:[],people:[]}};
    if(name==='work_inbox_v1')return {data:[{key:'dm:peer',label:'Minh',writable:true,last:null,canAssign:false,unread:1}]};
    if(name==='work_page_v1'||name==='work_page_v2')return {data:[{
      seq:1,body:'Bàn 12',mine:false,name:'Minh',request:null,sent_at:'2026-12-29',
    }]};
    throw Error(name);
  });
  const mounted=render(view());
  try {
    await screen.findByText('inboxSpaces.work');
    fireEvent.click(screen.getByText('Open work tab'));
    fireEvent.click(await screen.findByRole('button',{name:/22ABCDEF/}));
    fireEvent.click(await screen.findByText('Minh'));
    await screen.findByText('Bàn 12');
    const thread=mounted.container.querySelector('[data-work-thread]');
    expect(thread).toHaveTextContent('Lotus · #22ABCDEF');
    expect(thread).not.toHaveTextContent('11ABCDEF');
    expect(h.support.mock.calls.filter(([name])=>name.startsWith('work_')).every(([,args])=>args.p_club===second)).toBe(true);
    expect(mounted.container.textContent).not.toContain(second);
    roster.pop();
    await act(async()=>{fireEvent(window,new Event('online'))});
    await waitFor(()=>expect(mounted.container.querySelector('[data-work-thread]')).toBeNull());
    expect(screen.getByText('clubTasks.chooseClub')).toBeVisible();
    expect(h.support.mock.calls.some(([name,args])=>name.startsWith('work_')&&args.p_club===first)).toBe(false);
  } finally {mounted.unmount();Object.assign(FEATURES,flags)}
});

it('matches same-name colleagues to authorized staff records through search, chat and task creation', async () => {
  const flags={...FEATURES};
  Object.assign(FEATURES,{clubTasks:true,workChat:true});
  const club='11111111-1111-4111-8111-111111111111';
  const people=['2','3'].map(n=>({
    id:'22222222-2222-4222-8222-22222222222'+n,
    user:'33333333-3333-4333-8333-33333333333'+n,
    name:'Minh',dept:'service',leads:[],
  }));
  let eligible=people;
  h.support.mockReset().mockImplementation(async (name)=>{
    if(name==='club_task_clubs_v1')return {data:[{id:club,name:'Lotus'}]};
    if(name==='club_task_board_v1')return {data:{club,owner:false,tasks:[],people:eligible}};
    if(name==='work_inbox_v1')return {data:people.map(p=>({
      key:'dm:'+p.user,label:'Minh',writable:true,last:null,canAssign:true,unread:0,
    }))};
    if(name==='work_page_v1'||name==='work_page_v2')return {data:[{
      seq:1,body:'Bàn 12',mine:false,name:'Minh',request:null,sent_at:'2026-12-29',
    }]};
    throw Error(name);
  });
  const mounted=render(view());
  try {
    await screen.findByText('inboxSpaces.work');
    fireEvent.click(screen.getByText('Open work tab'));
    const search=await screen.findByLabelText('workChat.findRoom');
    await waitFor(()=>expect(mounted.container.querySelector('[data-work-inbox]')).toHaveTextContent('Minh · #222223'));
    fireEvent.change(search,{target:{value:'#222223'}});
    const list=mounted.container.querySelector('[data-work-inbox]')!;
    expect(list.children).toHaveLength(1);
    fireEvent.click(list.children[0]);
    await screen.findByText('Bàn 12');
    const thread=mounted.container.querySelector('[data-work-thread]')!;
    expect(thread).toHaveTextContent('Minh · #222223');
    expect(thread).not.toHaveTextContent(people[1].user);
    expect(h.support.mock.calls.find(([n])=>n.startsWith('work_page_'))?.[1].p_key).toBe('dm:'+people[1].user);
    fireEvent.click(thread.querySelector('[aria-label="clubTasks.create"]')!);
    await waitFor(()=>expect(thread.querySelector('summary')).not.toBeNull());
    fireEvent.click(thread.querySelector('summary')!);
    const picker=thread.querySelector('select[name=member]') as HTMLSelectElement;
    expect(picker.value).toBe('');
    expect(picker.options[1].textContent).not.toContain('workChat.peer');
    expect(picker.options[2].textContent).toContain('workChat.peer');
    expect(picker.options[2].value).toBe(people[1].id);
    expect(thread.querySelector('textarea[name=description]')).toHaveValue('');
    eligible=[];
    fireEvent(window,new Event('online'));
    await waitFor(()=>expect(thread).not.toHaveTextContent('#222223'));
    expect(thread.querySelector('select[name=member]')).toBeNull();
    expect(h.support.mock.calls.some(([n])=>n==='club_task_create_v2')).toBe(false);
  } finally {mounted.unmount();Object.assign(FEATURES,flags)}
});

it.each(['empty','failed'])('does not open private messages after the work roster becomes %s',async mode=>{
  const flags={...FEATURES};
  Object.assign(FEATURES,{clubTasks:true,workChat:true});
  const clubs=[{id:'00000000-0000-4000-8000-000000000001',name:'CLB A'},
    {id:'00000000-0000-4000-8000-000000000002',name:'CLB B'}];
  h.support.mockReset().mockResolvedValue({data:clubs});
  const mounted=render(view());
  try{
    await screen.findByText('inboxSpaces.work');
    fireEvent.click(screen.getByText('Open work tab'));
    await screen.findByText('CLB A');
    h.support.mockResolvedValue(mode==='empty'?{data:[]}:{error:{message:'private failure'}});
    await act(async()=>{fireEvent(window,new Event('online'))});
    expect(screen.queryByText('CLB A')).toBeNull();
    expect(mounted.container.querySelector('[data-selected]')).toHaveAttribute('data-selected','work');
    expect(screen.getByText(mode==='empty'?'inboxSpaces.unavailable':'clubTasks.failed')).toBeVisible();
    h.support.mockResolvedValue({data:clubs.slice(1)});
    fireEvent.click(screen.getByText('clubTasks.retry'));
    await screen.findByText('CLB B');
    expect(screen.getByText('clubTasks.chooseClub')).toBeVisible();
    expect(h.support.mock.calls.every(([name])=>name==='club_task_clubs_v1')).toBe(true);
    fireEvent.click(screen.getByText('Open booking tab'));
    expect(mounted.container.querySelector('[data-selected]')).toHaveAttribute('data-selected','bookings');
  }finally{mounted.unmount();Object.assign(FEATURES,flags)}
});
it('offers a separate workspace only to an actor with current club access',async()=>{
  const flags={...FEATURES};
  Object.assign(FEATURES,{clubTasks:true,workChat:true});
  h.support.mockReset().mockResolvedValue({data:[
    {id:'00000000-0000-4000-8000-000000000001',name:'A'},
    {id:'00000000-0000-4000-8000-000000000002',name:'B'}]});
  try{
    const mounted=render(view());
    await screen.findByText('inboxSpaces.work');
    expect(mounted.container.querySelector('details')).toBeNull();
    h.support.mockResolvedValue({data:[]});
    await act(async()=>{fireEvent(window,new Event('online'))});
    await waitFor(()=>expect(screen.queryByText('inboxSpaces.work')).toBeNull());
    expect(h.support.mock.calls.every(([n])=>n==='club_task_clubs_v1')).toBe(true);
    mounted.unmount();
  }finally{Object.assign(FEATURES,flags)}
});
 const archivedAt='2026-10-18T00:00:00Z';
 const archivedRead=(table:string)=>table==='booking_chats'?{data:[{...booking,archived_at:archivedAt}],error:null}:packet(table);
 it('shows an unarchive failure without exposing backend text or pretending the row moved',async()=>{
  h.admin=true;h.read.mockImplementation(archivedRead);h.write.mockResolvedValue({data:null,error:{message:'PRIVATE backend body'}});
  vi.spyOn(console,'error').mockImplementation(()=>{});
  render(view());const button=await screen.findByRole('button',{name:'chatInbox.unarchive'});fireEvent.click(button);
  expect(await screen.findByRole('alert')).toHaveTextContent('chatInbox.unarchiveUnknown');
  expect(screen.queryByText('PRIVATE backend body')).toBeNull();expect(button).toBeDisabled();
  expect(h.write).toHaveBeenCalledTimes(1);
 });
 it('blocks two immediate unarchive clicks and binds the write to the displayed archived timestamp',async()=>{
  h.admin=true;h.read.mockImplementation(archivedRead);const write=deferred();h.write.mockReturnValue(write.promise);
  render(view());const button=await screen.findByRole('button',{name:'chatInbox.unarchive'});
  fireEvent.click(button);fireEvent.click(button);await act(async()=>{});
  expect(h.write).toHaveBeenCalledTimes(1);expect(button).toBeDisabled();
  expect(h.write.mock.calls[0]).toEqual(['booking_chats',[{archived_at:null},['id','booking-a'],['archived_at',archivedAt]]]);
 });
 it('does not accept a zero-row unarchive as confirmation; fresh read recovery never retries the write',async()=>{
  h.admin=true;h.read.mockImplementation(archivedRead);h.write.mockResolvedValue({data:null,error:null});
  render(view());fireEvent.click(await screen.findByRole('button',{name:'chatInbox.unarchive'}));
  expect(await screen.findByRole('alert')).toHaveTextContent('chatInbox.unarchiveUnknown');
  fireEvent.click(screen.getByRole('button',{name:'chatInbox.retry'}));
  await waitFor(()=>expect(screen.queryByRole('alert')).toBeNull());
  expect(screen.getByRole('button',{name:'chatInbox.unarchive'})).not.toBeDisabled();expect(h.write).toHaveBeenCalledTimes(1);
 });
 it('moves an archived row only after a matching acknowledgement and canonical refresh',async()=>{
  h.admin=true;h.read.mockImplementation(archivedRead);
  h.write.mockImplementation(()=>{h.read.mockImplementation(packet);return {data:{id:'booking-a',archived_at:null},error:null};});
  render(view());fireEvent.click(await screen.findByRole('button',{name:'chatInbox.unarchive'}));
  await waitFor(()=>expect(screen.queryByRole('button',{name:'chatInbox.unarchive'})).toBeNull());
  expect(screen.getByText('PRIVATE BOOKING')).toBeInTheDocument();expect(screen.queryByRole('alert')).toBeNull();expect(h.write).toHaveBeenCalledTimes(1);
 });
 it('bounds an unarchive response and ignores late success without retrying it',async()=>{
  h.admin=true;h.read.mockImplementation(archivedRead);const write=deferred();h.write.mockReturnValue(write.promise);
  render(view());const button=await screen.findByRole('button',{name:'chatInbox.unarchive'});vi.useFakeTimers();
  fireEvent.click(button);await act(async()=>{await vi.advanceTimersByTimeAsync(15000);});
  expect(screen.getByRole('alert')).toHaveTextContent('chatInbox.unarchiveUnknown');expect(button).toBeDisabled();
  await act(async()=>write.resolve({data:{id:'booking-a',archived_at:null},error:null}));
  expect(screen.getByRole('alert')).toHaveTextContent('chatInbox.unarchiveUnknown');expect(button).toBeDisabled();expect(h.write).toHaveBeenCalledTimes(1);
 });
 it('does not unlock an unknown unarchive from a read started before the write',async()=>{
  h.admin=true;h.read.mockImplementation(archivedRead);h.write.mockResolvedValue({data:null,error:{message:'503'}});
  render(view());const button=await screen.findByRole('button',{name:'chatInbox.unarchive'});
  const old=deferred();h.read.mockImplementation(table=>table==='booking_chats'?old.promise:packet(table));
  fireEvent(document,new Event('visibilitychange'));await act(async()=>{});
  fireEvent.click(button);await screen.findByRole('alert');
  await act(async()=>old.resolve(archivedRead('booking_chats')));
  expect(button).toBeDisabled();expect(screen.getByRole('alert')).toHaveTextContent('chatInbox.unarchiveUnknown');expect(h.write).toHaveBeenCalledTimes(1);
 });
 it('ignores an old unarchive completion after account replacement',async()=>{
  h.admin=true;h.read.mockImplementation(archivedRead);const write=deferred();h.write.mockReturnValue(write.promise);
  const mounted=render(view());fireEvent.click(await screen.findByRole('button',{name:'chatInbox.unarchive'}));
  h.user={id:'actor-b'};h.session={access_token:'test-b'};h.read.mockResolvedValue({data:[],error:null});mounted.rerender(view());
  await screen.findByText('chatInbox.noBookings');const reads=h.read.mock.calls.length;
  await act(async()=>write.resolve({data:{id:'booking-a',archived_at:null},error:null}));
  expect(h.read).toHaveBeenCalledTimes(reads);expect(screen.queryByRole('alert')).toBeNull();expect(screen.queryByText('PRIVATE BOOKING')).toBeNull();expect(h.write).toHaveBeenCalledTimes(1);
 });
 it('does not replace a newer search with a late older response',async()=>{
  render(view());await screen.findByText('PRIVATE DM');vi.useFakeTimers();
  const old=deferred(),current=deferred();h.search.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise);
  const input=screen.getByPlaceholderText('chatInbox.searchUsers');
  fireEvent.change(input,{target:{value:'Alice'}});await act(async()=>{await vi.advanceTimersByTimeAsync(300);});
  fireEvent.change(input,{target:{value:'Bob'}});await act(async()=>{await vi.advanceTimersByTimeAsync(300);});
  await act(async()=>current.resolve({data:[{user_id:'friend-b',display_name:'CURRENT BOB'}],error:null}));
  expect(screen.getByText('CURRENT BOB')).toBeInTheDocument();
  await act(async()=>old.resolve({data:[{user_id:'friend-old',display_name:'STALE ALICE'}],error:null}));
  expect(screen.queryByText('STALE ALICE')).toBeNull();expect(screen.getByText('CURRENT BOB')).toBeInTheDocument();
 });
 it('bounds a hung search and ignores its late result instead of claiming no matches',async()=>{
  render(view());await screen.findByText('PRIVATE DM');vi.useFakeTimers();const old=deferred();h.search.mockReturnValue(old.promise);
  fireEvent.change(screen.getByPlaceholderText('chatInbox.searchUsers'),{target:{value:'Alice'}});
  await act(async()=>{await vi.advanceTimersByTimeAsync(15_300);});
  expect(screen.getByRole('status')).toHaveTextContent('chatInbox.searchFail');expect(h.signals.at(-1)?.aborted).toBe(true);
  await act(async()=>old.resolve({data:[{user_id:'friend-old',display_name:'LATE ALICE'}],error:null}));
  expect(screen.queryByText('LATE ALICE')).toBeNull();expect(screen.getByRole('status')).toHaveTextContent('chatInbox.searchFail');
  h.search.mockResolvedValue({data:[{user_id:'friend-new',display_name:'RETRIED ALICE'}],error:null});
  fireEvent.click(screen.getByRole('button',{name:'chatInbox.retry'}));await act(async()=>{await vi.advanceTimersByTimeAsync(300);});
  expect(screen.getByText('RETRIED ALICE')).toBeInTheDocument();expect(screen.queryByRole('status')).toBeNull();
 });
 it('hides previous clickable results immediately for a new query and after clearing input',async()=>{
  render(view());await screen.findByText('PRIVATE DM');vi.useFakeTimers();
  h.search.mockResolvedValueOnce({data:[{user_id:'old',display_name:'OLD MATCH'}],error:null});
  const input=screen.getByPlaceholderText('chatInbox.searchUsers');
  fireEvent.change(input,{target:{value:'Alice'}});await act(async()=>{await vi.advanceTimersByTimeAsync(300);});
  expect(screen.getByText('OLD MATCH')).toBeInTheDocument();
  const old=deferred();h.search.mockReturnValueOnce(old.promise);
  fireEvent.change(input,{target:{value:'Bob'}});expect(screen.queryByText('OLD MATCH')).toBeNull();
  await act(async()=>{await vi.advanceTimersByTimeAsync(300);});fireEvent.change(input,{target:{value:''}});
  expect(h.signals.at(-1)?.aborted).toBe(true);
  await act(async()=>old.resolve({data:[{user_id:'late',display_name:'CLEARED MATCH'}],error:null}));
  expect(screen.queryByText('CLEARED MATCH')).toBeNull();expect(screen.queryByRole('status')).toBeNull();
 });
 it('shows a search error rather than no matches for a failed search read',async()=>{
  render(view());await screen.findByText('PRIVATE DM');vi.useFakeTimers();h.search.mockResolvedValue({data:null,error:{message:'503'}});
  fireEvent.change(screen.getByPlaceholderText('chatInbox.searchUsers'),{target:{value:'Alice'}});
  await act(async()=>{await vi.advanceTimersByTimeAsync(300);});
  expect(screen.getByRole('status')).toHaveTextContent('chatInbox.searchFail');expect(screen.queryByText('chatInbox.noResultsFor')).toBeNull();
 });
 it('exposes unread failure without discarding loaded chats, retries only its read and clears after recovery',async()=>{
  h.unread.error='Không xác minh được số tin nhắn chưa đọc.';
  const mounted=render(view());await screen.findByText('PRIVATE BOOKING');
  expect(screen.getByRole('status')).toHaveTextContent(h.unread.error);
  fireEvent.click(screen.getByRole('button',{name:'chatInbox.retry'}));
  expect(h.unread.refresh).toHaveBeenCalledWith({silent:true});
  expect(screen.getByText('PRIVATE BOOKING')).toBeInTheDocument();
  h.unread.error=null;mounted.rerender(view());
  expect(screen.queryByRole('status')).toBeNull();expect(screen.getByText('PRIVATE BOOKING')).toBeInTheDocument();
 });
 it('does not turn a failed DM primary read into no conversations and recovers explicitly',async()=>{
  h.read.mockImplementation(table=>table==='direct_chats'?{data:null,error:{message:'503'}}:packet(table));
  render(view());await screen.findByText('PRIVATE BOOKING');
  expect(await screen.findByRole('status')).toHaveTextContent('chatInbox.loadFail');
  expect(screen.queryByText('chatInbox.noDM')).toBeNull();
  h.read.mockImplementation(packet);fireEvent.click(screen.getByRole('button',{name:'chatInbox.retry'}));
  await screen.findByText('PRIVATE DM');expect(screen.queryByRole('status')).toBeNull();
 });
 for(const kind of ['malformed','rejected'] as const)it(`does not claim empty after ${kind} DM read`,async()=>{
  h.read.mockImplementation(table=>table==='direct_chats'?(kind==='malformed'?{data:null,error:null}:Promise.reject(new Error('Failed to fetch'))):packet(table));
  render(view());expect(await screen.findByRole('status')).toHaveTextContent('chatInbox.loadFail');
  expect(screen.queryByText('chatInbox.noDM')).toBeNull();
 });
 for(const failedTable of ['profiles','direct_messages'])it(`retains the last complete DM snapshot if secondary ${failedTable} fails during refresh`,async()=>{
  render(view());await screen.findByText('PRIVATE DM');
  h.read.mockImplementation(table=>table===failedTable?{data:null,error:{message:'503'}}:packet(table));
  await act(async()=>{await h.dmRefresh();});
  expect(await screen.findByRole('status')).toHaveTextContent('chatInbox.loadFail');
  expect(screen.getByText('PRIVATE DM')).toBeInTheDocument();expect(screen.getByText('PRIVATE FRIEND')).toBeInTheDocument();
 });
 for(const table of ['chat_messages','direct_messages'])it(`bounds the whole ${table} read and ignores its result after retry`,async()=>{
  render(view());await screen.findByText('PRIVATE BOOKING');await screen.findByText('PRIVATE DM');vi.useFakeTimers();
  const old=deferred();h.read.mockImplementation(name=>name===table?old.promise:packet(name));
  if(table==='direct_messages'){act(()=>{void h.dmRefresh();});await act(async()=>{await vi.advanceTimersByTimeAsync(15_000);});}
  else {fireEvent(document,new Event('visibilitychange'));await act(async()=>{await vi.advanceTimersByTimeAsync(15_000);});}
  expect(screen.getByText('chatInbox.loadFail')).toBeInTheDocument();
  expect(screen.getByText('PRIVATE BOOKING')).toBeInTheDocument();expect(screen.getByText('PRIVATE DM')).toBeInTheDocument();
  h.read.mockImplementation(packet);fireEvent.click(screen.getByRole('button',{name:'chatInbox.retry'}));
  await act(async()=>{await Promise.resolve();});
  await act(async()=>old.resolve({data:[{chat_id:'booking-a',content:'LATE BOOKING',kind:'text'},{chat_id:'dm-a',content:'LATE DM',kind:'text'}],error:null}));
  expect(screen.queryByText('LATE BOOKING')).toBeNull();expect(screen.queryByText('LATE DM')).toBeNull();
 });
 it.each(['online','visibilitychange','pageshow','SUBSCRIBED'])('recovers a missed DM on %s without replaying writes',async event=>{
  const mounted=render(view());await screen.findByText('PRIVATE DM');
  h.read.mockImplementation(table=>table==='direct_messages'?{data:[{chat_id:'dm-a',sender_id:'friend-a',content:'MISSED DM',kind:'text'}]}:packet(table));
  if(event==='SUBSCRIBED')act(()=>h.dmStatus(event));
  else if(event==='pageshow')fireEvent(window,new PageTransitionEvent('pageshow',{persisted:true}));
  else fireEvent(event==='online'?window:document,new Event(event));
  await screen.findByText('MISSED DM');
  expect(h.write).not.toHaveBeenCalled();
  mounted.unmount();h.read.mockClear();
  fireEvent(window,new Event('online'));await act(async()=>{});
  expect(h.read).not.toHaveBeenCalled();
 });
 it('retires stalled DM reads in the background and ignores late results across reconnect',async()=>{
  const old=deferred();
  h.read.mockImplementation(table=>table==='direct_messages'?old.promise:packet(table));
  render(view());
  await waitFor(()=>expect(h.read).toHaveBeenCalledWith('direct_messages'));
  const visibility=vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');
  fireEvent(document,new Event('visibilitychange'));
  h.read.mockClear();
  await act(async()=>{void h.dmRefresh();fireEvent(window,new Event('online'))});
  expect(h.read).not.toHaveBeenCalledWith('direct_chats');
  h.read.mockImplementation(table=>table==='direct_messages'?{data:[{chat_id:'dm-a',sender_id:'friend-a',content:'FRESH DM',kind:'text'}]}:packet(table));
  visibility.mockReturnValue('visible');fireEvent(document,new Event('visibilitychange'));
  await screen.findByText('FRESH DM');
  await act(async()=>old.resolve(packet('direct_messages')));
  expect(screen.queryByText('PRIVATE DM')).toBeNull();
  expect(h.read.mock.calls.filter(([table])=>table==='direct_chats')).toHaveLength(1);
 });
 it('coalesces DM refresh bursts while a read is in flight',async()=>{
  const old=deferred();h.read.mockImplementation(table=>table==='direct_chats'?old.promise:packet(table));
  render(view());await waitFor(()=>expect(h.read.mock.calls.filter(([table])=>table==='direct_chats')).toHaveLength(1));
  act(()=>{void h.dmRefresh();void h.dmRefresh();void h.dmRefresh();});
  expect(h.read.mock.calls.filter(([table])=>table==='direct_chats')).toHaveLength(1);
  h.read.mockImplementation(packet);await act(async()=>old.resolve(packet('direct_chats')));
  await waitFor(()=>expect(h.read.mock.calls.filter(([table])=>table==='direct_chats')).toHaveLength(2));
 });
 it.each(['pagehide','offline','hidden'])('retires the private booking snapshot on %s until fresh access is confirmed',async event=>{
  render(view());await screen.findByText('PRIVATE BOOKING');
  const old=deferred(),next=deferred();
  h.read.mockImplementation(table=>table==='chat_messages'?old.promise:packet(table));
  h.read.mockClear();
  fireEvent(document,new Event('visibilitychange'));
  await waitFor(()=>expect(h.read).toHaveBeenCalledWith('chat_messages'));
  const visibility=vi.spyOn(document,'visibilityState','get');
  if(event==='hidden'){
   visibility.mockReturnValue('hidden');fireEvent(document,new Event('visibilitychange'));
  }else fireEvent(window,new Event(event));
  expect(screen.queryByText('PRIVATE BOOKING')).toBeNull();
  h.read.mockClear();
  h.read.mockImplementation(table=>table==='booking_chats'?next.promise:packet(table));
  visibility.mockReturnValue('visible');
  if(event==='hidden')fireEvent(document,new Event('visibilitychange'));
  else fireEvent(window,new Event(event==='offline'?'online':'pageshow'));
  await waitFor(()=>expect(h.read).toHaveBeenCalledWith('booking_chats'));
  await act(async()=>next.resolve({data:[],error:null}));
  await act(async()=>old.resolve(packet('chat_messages')));
  expect(screen.queryByText('PRIVATE BOOKING')).toBeNull();
  expect(h.read.mock.calls.filter(([table])=>table==='booking_chats')).toHaveLength(1);
  expect(h.write).not.toHaveBeenCalled();
 });
 it('does not poll bookings while hidden and refreshes on visible reconnect',async()=>{
  vi.useFakeTimers();render(view());await act(async()=>{await vi.advanceTimersByTimeAsync(0);});
  const initial=h.read.mock.calls.filter(([table])=>table==='booking_chats').length;expect(initial).toBe(1);
  const visibility=vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');
  await act(async()=>{await vi.advanceTimersByTimeAsync(45_000);});
  expect(h.read.mock.calls.filter(([table])=>table==='booking_chats')).toHaveLength(initial);
  visibility.mockReturnValue('visible');fireEvent(window,new Event('online'));
  await act(async()=>{await vi.advanceTimersByTimeAsync(0);});
  expect(h.read.mock.calls.filter(([table])=>table==='booking_chats')).toHaveLength(initial+1);
  const online=vi.spyOn(navigator,'onLine','get').mockReturnValue(false);
  await act(async()=>{await vi.advanceTimersByTimeAsync(30_000);});
  expect(h.read.mock.calls.filter(([table])=>table==='booking_chats')).toHaveLength(initial+1);
  online.mockReturnValue(true);fireEvent(window,new Event('online'));
  await act(async()=>{await vi.advanceTimersByTimeAsync(0);});
  expect(h.read.mock.calls.filter(([table])=>table==='booking_chats')).toHaveLength(initial+2);
 });
 for(const change of ['actor','session'] as const){
  it(`hides loaded booking and DM content immediately on ${change} replacement`,async()=>{
   const mounted=render(view());await screen.findByText('PRIVATE BOOKING');await screen.findByText('PRIVATE DM');
   h.read.mockImplementation(()=>new Promise(()=>{}));
   if(change==='actor')h.user={id:'actor-b'};else h.session={access_token:'test-b'};
   mounted.rerender(view());
   expect(screen.queryByText('PRIVATE BOOKING')).toBeNull();expect(screen.queryByText('PRIVATE DM')).toBeNull();expect(screen.queryByText('PRIVATE FRIEND')).toBeNull();
  });
 }
 it('does not publish actor A late secondary reads into actor B inbox',async()=>{
  const old=deferred();h.read.mockImplementation(table=>table==='chat_messages'||table==='direct_messages'?old.promise:packet(table));
  const mounted=render(view());await waitFor(()=>expect(h.read.mock.calls.some(([table])=>table==='direct_messages')).toBe(true));
  h.user={id:'actor-b'};h.read.mockResolvedValue({data:[],error:null});mounted.rerender(view());
  await act(async()=>old.resolve({data:[{chat_id:'booking-a',content:'LATE PRIVATE',kind:'text'},{chat_id:'dm-a',content:'LATE PRIVATE DM',kind:'text'}],error:null}));
  expect(screen.queryByText('LATE PRIVATE')).toBeNull();expect(screen.queryByText('LATE PRIVATE DM')).toBeNull();
 });
 it('does not revive an old actor booking after the new actor authoritative empty read',async()=>{
  const old=deferred();h.read.mockImplementation(table=>table==='booking_chats'?old.promise:{data:[],error:null});
  const mounted=render(view());await waitFor(()=>expect(h.read).toHaveBeenCalledWith('booking_chats'));
  h.user={id:'actor-b'};h.read.mockResolvedValue({data:[],error:null});mounted.rerender(view());
  await act(async()=>old.resolve({data:[booking],error:null}));
  expect(mounted.container.querySelector('a[href^="/chat/tour-a"]')).toBeNull();
 });
it('keeps retry visible alongside personal bookings after a failed club lookup',async()=>{
  const flags={...FEATURES};
  Object.assign(FEATURES,{bookingSupport:true});
  const id='00000000-0000-4000-8000-000000000001';
  h.support.mockReset().mockResolvedValueOnce({status:503,error:{message:'offline'}})
    .mockImplementation(async name=>name==='booking_support_clubs_v1'
      ?{data:[{id,name:'Lotus',owner:false}]}:{data:{club:id,owner:false,agents:[],items:[]}});
  const mounted=render(view());
  try{
    fireEvent.click(screen.getByText('Open booking tab'));
    await screen.findByText('PRIVATE BOOKING');
    expect(screen.queryByText('Lotus')).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'chatInbox.retry'}));
    await screen.findByText('bookingSupport.empty');
    expect(screen.queryByText('PRIVATE BOOKING')).toBeNull();
    expect(h.support.mock.calls.map(([name])=>name)).toEqual(['booking_support_clubs_v1','booking_support_clubs_v1','booking_support_queue_v1']);
    expect(h.write).not.toHaveBeenCalled();
  }finally{mounted.unmount();Object.assign(FEATURES,flags)}
});
it('rechecks newly delegated support access on return and drops removed clubs',async()=>{
  const flags={...FEATURES};
  Object.assign(FEATURES,{bookingSupport:true});
  const id='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002';
  let clubs:{id:string;name:string;owner:boolean}[]=[];
  h.support.mockReset().mockImplementation(async (name,args)=>name==='booking_support_clubs_v1'
    ?{data:clubs}:{data:{club:args.p_club,owner:false,agents:[],items:[]}});
  const mounted=render(view());
  const hidden=vi.spyOn(document,'hidden','get');
  try{
    fireEvent.click(screen.getByText('Open booking tab'));
    await screen.findByText('PRIVATE BOOKING');
    clubs=[{id,name:'Lotus',owner:false},{id:other,name:'River',owner:false}];
    fireEvent(window,new Event('online'));
    fireEvent.click(await screen.findByText('Lotus'));
    await screen.findByText('bookingSupport.empty');
    hidden.mockReturnValue(true);fireEvent(document,new Event('visibilitychange'));
    clubs=clubs.slice(1);
    hidden.mockReturnValue(false);fireEvent(document,new Event('visibilitychange'));
    await waitFor(()=>expect(screen.queryByText('Lotus')).toBeNull());
    expect(await screen.findByRole('button',{name:'River'})).toHaveAttribute('aria-pressed','false');
    expect(h.support.mock.calls.filter(([name])=>name==='booking_support_queue_v1')).toHaveLength(1);
    fireEvent.click(screen.getByText('River'));
    await screen.findByText('bookingSupport.empty');
    expect(h.support.mock.calls.at(-1)?.[1]).toMatchObject({p_club:other});
    expect(h.write).not.toHaveBeenCalled();
  }finally{hidden.mockRestore();mounted.unmount();Object.assign(FEATURES,flags)}
});
it('ignores an older club grant that arrives after access has been withdrawn',async()=>{
  const flags={...FEATURES};
  Object.assign(FEATURES,{bookingSupport:true});
  const id='00000000-0000-4000-8000-000000000001';
  let finish!:(response:unknown)=>void;
  h.support.mockReset().mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve})).mockResolvedValue({data:[]});
  const mounted=render(view());
  try{
    fireEvent.click(screen.getByText('Open booking tab'));
    await waitFor(()=>expect(h.support).toHaveBeenCalledTimes(1));
    fireEvent(window,new Event('online'));
    await screen.findByText('PRIVATE BOOKING');
    await act(async()=>{finish({data:[{id,name:'Former club',owner:false}]})});
    expect(screen.queryByText('Former club')).toBeNull();
    expect(screen.queryByText('bookingSupport.title')).toBeNull();
    expect(h.support.mock.calls.map(([name])=>name)).toEqual(['booking_support_clubs_v1','booking_support_clubs_v1']);
  }finally{mounted.unmount();Object.assign(FEATURES,flags)}
});
});
