import {MemoryRouter,useLocation,useNavigate} from 'react-router-dom';
import {act,fireEvent,render as mount,screen,waitFor} from '@testing-library/react';
import {beforeEach,expect,it,vi} from 'vitest';
import {BookingSupport} from './BookingSupport';

import {useBookingSeen} from '@/hooks/useBookingSeen';
vi.mock('@/hooks/useBookingSeen',async original=>{
  const actual=await original<typeof import('@/hooks/useBookingSeen')>();
  return {...actual,useBookingSeen:vi.fn(actual.useBookingSeen)};
});
const render=(ui:React.ReactElement)=>mount(ui,{wrapper:MemoryRouter});
const rpc=vi.hoisted(()=>vi.fn());
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc}}));
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string)=>key})}));
const club='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002';
let revision=0;
beforeEach(()=>{
 revision=0;
 rpc.mockReset().mockImplementation(async(name:string,args:Record<string,string>)=>{
  if(name==='booking_support_clubs_v1')return {data:[{id:club,name:'Lotus',owner:false},{id:other,name:'River',owner:false}]};
  if(args.p_club!==club)return {error:{code:'42501'}};
  if(name==='booking_support_thread_v1')return {data:[{id:club,guest:true,kind:'text',created_at:'2026-12-21',body:'Test guest'}]};
  if(name==='booking_support_act_v1')return {data:++revision};
  return {data:{club,owner:false,agents:[],items:[{id:club,guest:'Lan',tour:'Day one',state:revision?'working':'new',revision,assignee:null,mine:!!revision,canManage:false}]}};
 });
});
it('opening a thread leaves it pending and claim sends one versioned command',async()=>{
 render(<BookingSupport/>);
 fireEvent.click(await screen.findByText('Lotus'));
 fireEvent.click(await screen.findByText('Lan'));
 await screen.findByText('Test guest');
 expect(rpc.mock.calls.some(([n])=>n==='booking_support_act_v1')).toBe(false);
 const claim=screen.getByText('bookingSupport.claim');
 fireEvent.click(claim);fireEvent.click(claim);
 await screen.findByText('bookingSupport.resolve');
 expect(rpc.mock.calls.filter(([n])=>n==='booking_support_act_v1')).toEqual([['booking_support_act_v1',expect.objectContaining({p_chat:club,p_club:club,p_action:'claim',p_revision:0,p_request:expect.any(String)})]]);
});
it('clears the previous club before the denied request resolves',async()=>{
 render(<BookingSupport/>);
 fireEvent.click(await screen.findByText('Lotus'));
 await screen.findByText('Lan');
 fireEvent.click(screen.getByText('River'));
 expect(screen.queryByText('Lan')).toBeNull();
 await waitFor(()=>expect(screen.getByRole('alert')).toBeTruthy());
 expect(screen.queryByText('Lan')).toBeNull();
});
it('reconciles a lost reply acknowledgement by request ID without sending again',async()=>{
 revision=1;
 const normal=rpc.getMockImplementation()!;
 let key:string|undefined;
 rpc.mockImplementation(async(name,args)=>{
  if(name==='booking_support_act_v1'){
   key=args.p_request;revision++;throw new Error('timeout');
  }
  if(name==='booking_support_thread_v1'&&key)return {data:[{id:other,guest:false,body:'Confirmed',kind:'text',created_at:'2026-12-21',request:key}]};
  return normal(name,args);
 });
 render(<BookingSupport/>);
 fireEvent.click(await screen.findByText('Lotus'));
 fireEvent.click(await screen.findByText('Lan'));
 await screen.findByText('Test guest');
 const input=screen.getByRole('textbox') as HTMLTextAreaElement;
 fireEvent.change(input,{target:{value:'Confirmed'}});
 fireEvent.click(screen.getByRole('button',{name:'bookingSupport.reply'}));
 await waitFor(()=>expect(input.value).toBe(''));
 expect(screen.queryByRole('alert')).toBeNull();
 expect(rpc.mock.calls.filter(([n])=>n==='booking_support_act_v1')).toHaveLength(1);
});

async function prepareReply(){
  revision=1;
  const view=render(<BookingSupport actor={club}/>);
  fireEvent.click(await screen.findByText('Lotus'));
  fireEvent.click(await screen.findByText('Lan'));
  await screen.findByText('Test guest');
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'Draft A'}});
  return view;
}
it('invalidates club selection, history and draft synchronously on actor switch',async()=>{
  const view=await prepareReply();
  rpc.mockImplementationOnce(()=>new Promise(()=>{}));
  view.rerender(<BookingSupport actor={other}/>);
  expect(screen.queryByText('Test guest')).toBeNull();
  expect(screen.queryByText('Lotus')).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
});
it('keeps unsent text on return to a still assigned ticket',async()=>{
  await prepareReply();
  fireEvent.click(screen.getByRole('button',{name:'common.back'}));
  fireEvent.click(await screen.findByText('Lan'));
  expect(await screen.findByRole('textbox')).toHaveValue('Draft A');
});
it('purges a draft after a handoff even if the ticket later returns',async()=>{
  await prepareReply();
  rpc.mockResolvedValueOnce({data:{club,owner:false,agents:[],items:[
    {id:club,guest:'Lan',tour:'Day one',state:'working',revision:2,assignee:other,mine:false,canManage:false}]}});
  await act(async()=>{fireEvent(window,new Event('online'))});
  expect(screen.queryByRole('textbox')).toBeNull();
  revision=3;
  await act(async()=>{fireEvent(window,new Event('online'))});
  expect(await screen.findByRole('textbox')).toHaveValue('');
});
it('removes stale content on a stalled read and recovers only after revalidation',async()=>{
  const view=await prepareReply();
  vi.useFakeTimers();
  try{
    rpc.mockImplementationOnce(()=>new Promise(()=>{}));
    fireEvent(window,new Event('online'));
    await act(async()=>{await vi.advanceTimersByTimeAsync(7000)});
    expect(screen.queryByText('Test guest')).toBeNull();
    await act(async()=>{fireEvent.click(screen.getByText('chatInbox.retry'))});
    expect(screen.getByRole('textbox')).toHaveValue('Draft A');
  }finally{view.unmount();vi.useRealTimers()}
});
it('releases a hung reply after reconciliation and reuses the command ID only on manual retry',async()=>{
  const view=await prepareReply();
  vi.useFakeTimers();
  try{
    rpc.mockImplementationOnce(()=>new Promise(()=>{}));
    const send=()=>fireEvent.click(screen.getByRole('button',{name:'bookingSupport.reply'}));
    send();
    await act(async()=>{await vi.advanceTimersByTimeAsync(12000)});
    expect(screen.getByRole('textbox')).toBeEnabled();
    const sent=()=>rpc.mock.calls.filter(([name])=>name==='booking_support_act_v1');
    expect(sent()).toHaveLength(1);
    await act(async()=>{send()});
    expect(sent()).toHaveLength(2);
    expect(sent()[0]).toEqual(sent()[1]);
  }finally{view.unmount();vi.useRealTimers()}
});

it('does not show draft or controls until the selected conversation is revalidated',async()=>{
  await prepareReply();
  fireEvent.click(screen.getByRole('button',{name:'common.back'}));
  const entry=await screen.findByText('Lan');
  await act(async()=>{});
  rpc.mockImplementationOnce(()=>new Promise(()=>{}));
  fireEvent.click(entry);
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByText('bookingSupport.resolve')).toBeNull();
});
it('drops write controls on reassignment without waiting for message history',async()=>{
  await prepareReply();
  rpc.mockResolvedValueOnce({data:{club,owner:false,agents:[],items:[
    {id:club,guest:'Lan',tour:'Day one',state:'working',revision:2,assignee:other,mine:false,canManage:false}]}})
    .mockImplementationOnce(()=>new Promise(()=>{}));
  await act(async()=>{fireEvent(window,new Event('online'))});
  expect(screen.queryByRole('textbox')).toBeNull();
});
it.each(['different','none'] as const)('rediscovers support clubs after a denied queue read (%s)',async mode=>{
  await prepareReply();
  rpc.mockClear();
  rpc.mockResolvedValueOnce({status:403,error:{code:'42501'}});
  await pollQueue();
  expect(screen.queryByText('Test guest')).toBeNull();
  expect(screen.queryByDisplayValue('Draft A')).toBeNull();
  const remaining=mode==='different'?[{id:other,name:'River',owner:false}]:[];
  rpc.mockResolvedValueOnce({data:remaining});
  await act(async()=>{fireEvent.click(screen.getByText('chatInbox.retry'))});
  expect(rpc.mock.calls.map(([name])=>name)).toEqual(['booking_support_queue_v1','booking_support_clubs_v1']);
  expect(screen.queryByText('Lotus')).toBeNull();
  if(mode==='different'){
    expect(screen.getByText('bookingSupport.chooseClub')).toBeVisible();
    expect(screen.getByRole('button',{name:'River'})).toHaveAttribute('aria-pressed','false');
    rpc.mockResolvedValueOnce({data:{club:other,owner:false,agents:[],items:[]}});
    fireEvent.click(screen.getByText('River'));
    await screen.findByText('bookingSupport.empty');
    expect(rpc).toHaveBeenLastCalledWith('booking_support_queue_v1',{p_club:other});
  }else expect(screen.queryByText('River')).toBeNull();
  expect(rpc.mock.calls.some(([name])=>name==='booking_support_act_v1')).toBe(false);
});

it('clears drafts if access is denied between two successful reads',async()=>{
  await prepareReply();
  rpc.mockResolvedValueOnce({status:403,error:{code:'42501'}});
  fireEvent(window,new Event('online'));
  fireEvent.click(await screen.findByText('chatInbox.retry'));
  expect(await screen.findByRole('textbox')).toHaveValue('');
});

it('filters unresolved requests by assignment or phase without changing the queue',async()=>{
  const normal=rpc.getMockImplementation()!;
  rpc.mockImplementation(async(name,args)=>{
    const result=await normal(name,args);
    if(name==='booking_support_queue_v1'){
      result.data.items.push({...result.data.items[0],id:other,mine:true,state:'waiting',guest:'Hà'});
    }
    return result;
  });
  render(<BookingSupport actor={club}/>);
  fireEvent.click(await screen.findByText('Lotus'));
  await screen.findByText('Lan');
  fireEvent.click(screen.getByRole('button',{name:/bookingSupport.assignedToMe/}));
  expect(screen.queryByText('Lan')).toBeNull();
  expect(screen.getByText('Hà')).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:/bookingSupport.new/}));
  expect(screen.getByText('Lan')).toBeVisible();
  expect(screen.queryByText('Hà')).toBeNull();
  expect(rpc.mock.calls).toHaveLength(2);
});
it('finds older text without sending the query or triggering a booking command',async()=>{
  Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:vi.fn()});
  const normal=rpc.getMockImplementation()!;
  const recent=Array.from({length:60},(_,i)=>({
    id:club.slice(0,-3)+String(i+10).padStart(3,'0'),guest:true,kind:'text',body:'Hello '+i,created_at:'2026-12-21T12:00:00Z'
  }));
  rpc.mockImplementation(async(name,args)=>{
    if(name==='booking_support_thread_v1')return {data:args.p_before?
      [{id:club,guest:true,kind:'text',body:'Đặt hai suất',created_at:'2026-12-21T09:00:00Z'}]:recent};
    return normal(name,args);
  });
  render(<BookingSupport actor={club}/>);
  fireEvent.click(await screen.findByText('Lotus'));
  fireEvent.click(await screen.findByText('Lan'));
  await screen.findByText('Hello 59');
  fireEvent.click(screen.getByLabelText('threadFind.open'));
  const input=screen.getByRole('searchbox');
  fireEvent.change(input,{target:{value:'dat hai suat'}});
  fireEvent.keyDown(input,{key:'Enter'});
  await waitFor(()=>expect(document.querySelector('[data-found]')).toHaveTextContent('Đặt hai suất'));
  expect(document.querySelector('[data-found] time')).toHaveAttribute('datetime','2026-12-21T09:00:00Z');
  expect(rpc.mock.calls.at(-1)).toEqual(['booking_support_thread_v1',{p_club:club,p_chat:club,p_before:recent[0].id}]);
  expect(JSON.stringify(rpc.mock.calls)).not.toContain('dat hai suat');
  expect(rpc.mock.calls.some(([name])=>name==='booking_support_act_v1')).toBe(false);
  fireEvent.click(screen.getByText('River'));
  expect(screen.queryByRole('searchbox')).toBeNull();
  expect(screen.queryByText('Đặt hai suất')).toBeNull();
});

it('does not display or fetch a reply while inactive and waits for renewed authority',async()=>{
  const view=await prepareReply();
  view.rerender(<BookingSupport actor={club} visible={false}/>);
  const count=rpc.mock.calls.length;
  fireEvent(window,new Event('online'));
  expect(rpc).toHaveBeenCalledTimes(count);
  expect(screen.queryByText('Test guest')).toBeNull();
  rpc.mockResolvedValueOnce({status:403,error:{code:'42501'}});
  view.rerender(<BookingSupport actor={club}/>);
  await screen.findByText('chatInbox.retry');
  expect(screen.queryByDisplayValue('Draft A')).toBeNull();
  fireEvent.click(screen.getByText('chatInbox.retry'));
  expect(await screen.findByRole('textbox')).toHaveValue('');
});

async function supportHandoff(manager:boolean,claimed=true,extra:{id:string;user:string;name:string;enabled:boolean}[]=[]){
 const agent={id:other,user:other,name:'Mai',enabled:true};
 const ticket={id:club,guest:'Lan',tour:'Day one',state:claimed?'working':'new',revision:claimed?1:0,assignee:claimed?club:null,mine:!manager&&claimed,canManage:manager};
 const bookings={club,owner:manager,agents:[agent,...extra],items:[ticket]};
 rpc.mockImplementation(async(name,args)=>{
   if(name==='booking_support_clubs_v1')return {data:[{id:club,name:'Lotus',owner:manager}]};
   if(name==='booking_support_thread_v1')return {data:[{id:club,guest:true,kind:'text',created_at:'2026-12-21',body:'Test guest'}]};
   if(name==='booking_support_act_v1'){
     ticket.assignee=other;ticket.mine=false;ticket.state='working';ticket.revision++;
     if(args.p_action==='claim')return {error:{code:'40001',message:'booking_changed'}};
     return {data:ticket.revision};
   }
   return {data:bookings};
 });
 render(<BookingSupport/>);
 fireEvent.click(await screen.findByText('Lan'));
 await screen.findByText('Test guest');
 return {agent,ticket};
}
const pollQueue=async()=>{await act(async()=>{fireEvent(window,new Event('online'))})};
it('retains an owner handoff across an unchanged poll and submits exactly one versioned command',async()=>{
 await supportHandoff(true);
 fireEvent.change(screen.getByRole('combobox'),{target:{value:other}});
 await pollQueue();
 expect(screen.getByRole('combobox')).toHaveValue(other);
 const send=screen.getByRole('button',{name:'bookingSupport.transfer'});
 await act(async()=>{fireEvent.click(send);fireEvent.click(send)});
 expect(rpc.mock.calls.filter(([n])=>n==='booking_support_act_v1')).toEqual([['booking_support_act_v1',expect.objectContaining({p_target:other,p_revision:1,p_action:'transfer',p_club:club,p_chat:club,p_body:null})]]);
 expect(screen.queryByRole('combobox')).toBeNull();
});
it.each(['revision','staff','revoked'])('requires a new handoff choice after a changed %s',async reason=>{
 const {agent,ticket}=await supportHandoff(false);
 fireEvent.change(screen.getByRole('combobox'),{target:{value:other}});
 if(reason==='revision')ticket.revision++;
 if(reason==='staff')agent.id=club;
 if(reason==='revoked')agent.enabled=false;
 await pollQueue();
 agent.enabled=true;
 await pollQueue();
 expect(screen.getByRole('combobox')).toHaveValue('');
 expect(screen.queryByRole('button',{name:'bookingSupport.transfer'})).toBeNull();
 expect(rpc.mock.calls.some(([n])=>n==='booking_support_act_v1')).toBe(false);
});
it('shows a competing claim and the confirmed assignee without offering a retry',async()=>{
 await supportHandoff(false,false);
 fireEvent.click(screen.getByText('bookingSupport.claim'));
 await screen.findByText(/bookingSupport.working · Mai/);
 expect(screen.getByRole('alert')).toHaveTextContent('bookingSupport.claimTaken');
 expect(screen.queryByText('bookingSupport.claim')).toBeNull();
 expect(screen.queryByRole('textbox')).toBeNull();
 expect(rpc.mock.calls.filter(([n])=>n==='booking_support_act_v1')).toHaveLength(1);
});

it('removes revoked recipients as soon as the queue responds even with pending history',async()=>{
 const {agent}=await supportHandoff(true);
 fireEvent.change(screen.getByRole('combobox'),{target:{value:other}});
 agent.enabled=false;
 const current=rpc.getMockImplementation()!;
 rpc.mockImplementation((n,a)=>n==='booking_support_thread_v1'?new Promise(()=>{}):current(n,a));
 await pollQueue();
 expect(screen.queryByRole('combobox')).toBeNull();
 expect(screen.queryByRole('button',{name:'bookingSupport.transfer'})).toBeNull();
});

it.each(['complete','denied','repeated'])('checks intermediate support pages after a burst (%s)',async mode=>{
 const normal=rpc.getMockImplementation()!;
 const all=Array.from({length:174},(_,i)=>({id:club.slice(0,-3)+String(i+1).padStart(3,'0'),
   guest:true,kind:'text',body:'Customer '+i,created_at:'2026-12-21T12:00:00Z'}));
 let count=53;
 rpc.mockImplementation(async(name,args)=>{
   if(name!=='booking_support_thread_v1')return normal(name,args);
   if(args.p_before&&mode==='denied')return {error:{code:'42501'}};
   const end=args.p_before&&mode!=='repeated'?all.findIndex(m=>m.id===args.p_before):count;
   return {data:all.slice(0,end).slice(-60)};
 });
 render(<BookingSupport actor={club}/>);
 fireEvent.click(await screen.findByText('Lotus'));
 fireEvent.click(await screen.findByText('Lan'));
 const first=await screen.findByText('Customer 0');
 const area=first.closest('[data-find-id]')!.parentElement!;
 Object.defineProperties(area,{scrollHeight:{value:2000},clientHeight:{value:300}});
 area.scrollTop=130;fireEvent.scroll(area);
 count=all.length;await pollQueue();
 if(mode==='complete'){
   expect(Array.from(area.querySelectorAll('[data-find-id]'),el=>el.getAttribute('data-find-id'))).toEqual(all.map(m=>m.id));
   expect(area.scrollTop).toBe(130);
   expect(screen.getByRole('button',{name:/bookingSupport.more/})).toBeVisible();
 }else{
   expect(screen.queryByText('Customer 173')).toBeNull();
   expect(screen.queryByText('Customer 0')).toBeNull();
   expect(screen.getByRole('alert')).toBeVisible();
 }
 expect(rpc.mock.calls.some(([name])=>name==='booking_support_act_v1')).toBe(false);
});

it('discards the customer queue on read denial and verifies club scope again on retry',async()=>{
  render(<BookingSupport actor="agent"/>);
  fireEvent.click(await screen.findByText('Lotus'));
  fireEvent.click(await screen.findByText('Lan'));
  await screen.findByText('Test guest');
  const deny=vi.mocked(useBookingSeen).mock.calls.at(-1)?.[5];
  expect(deny).toBeTypeOf('function');
  act(()=>deny());
  expect(screen.queryByText('Test guest')).toBeNull();
  expect(screen.queryByText('Lan')).toBeNull();
  expect(screen.queryByText('bookingSupport.claim')).toBeNull();
  rpc.mockResolvedValueOnce({data:[]});
  fireEvent.click(screen.getByText('chatInbox.retry'));
  await waitFor(()=>expect(rpc.mock.calls.filter(([name])=>name==='booking_support_clubs_v1')).toHaveLength(2));
  expect(screen.queryByText('Lotus')).toBeNull();
  expect(rpc.mock.calls.some(([n])=>n==='booking_support_act_v1')).toBe(false);
});

it('distinguishes staff namesakes and invalidates a handoff when the displayed identity changes',async()=>{
 const staff='00000000-0000-4000-8000-0000ab000002';
 const user='00000000-0000-4000-8000-000000009876';
 const second={id:staff,user,name:'MAI',enabled:true};
 await supportHandoff(true,true,[second]);
 expect(screen.getByRole('option',{name:'Mai · #00000002'})).toHaveValue(other);
 expect(screen.getByRole('option',{name:'MAI · #AB000002'})).toHaveValue(user);
 const select=screen.getByRole('combobox');
 fireEvent.change(select,{target:{value:user}});
 await pollQueue();
 expect(select).toHaveValue(user);
 second.name='Linh';
 await pollQueue();
 expect(screen.getByRole('combobox')).toHaveValue('');
 expect(screen.queryByRole('button',{name:'bookingSupport.transfer'})).toBeNull();
 expect(rpc.mock.calls.some(([n])=>n==='booking_support_act_v1')).toBe(false);
 fireEvent.change(screen.getByRole('combobox'),{target:{value:user}});
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'bookingSupport.transfer'}))});
 expect(rpc.mock.calls.filter(([n])=>n==='booking_support_act_v1')).toEqual([['booking_support_act_v1',expect.objectContaining({p_target:user,p_action:'transfer'})]]);
});

const replyCommands=()=>rpc.mock.calls.filter(([name,args])=>name==='booking_support_act_v1'&&args.p_action==='reply').map(([,args])=>args);
async function sendReply(){
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'bookingSupport.reply'})));
}
it('replays the original reply when a lost confirmation has fallen outside the newest page',async()=>{
  await prepareReply();
  const normal=rpc.getMockImplementation()!;
  const committed=new Map<string,number>();
  rpc.mockImplementation(async(name,args)=>{
    if(name!=='booking_support_act_v1'||args.p_action!=='reply')return normal(name,args);
    const prior=committed.get(args.p_request);
    if(prior)return {data:prior};
    committed.set(args.p_request,++revision);
    return {status:503,error:{}};
  });
  await sendReply();
  expect(screen.getByRole('textbox')).toHaveValue('Draft A');
  await act(async()=>fireEvent.click(screen.getByText('bookingSupport.wait')));
  fireEvent.click(screen.getByRole('button',{name:'common.back'}));
  fireEvent.click(await screen.findByText('Lan'));
  await screen.findByRole('textbox');
  expect(replyCommands()).toHaveLength(1);
  await sendReply();
  expect(replyCommands()[1]).toEqual(replyCommands()[0]);
  expect(committed.size).toBe(1);
  expect(screen.getByRole('textbox')).toHaveValue('');
});
it('only rebases an uncertain reply after an explicit server revision conflict and manual confirmation',async()=>{
  await prepareReply();
  rpc.mockImplementationOnce(async()=>{revision=2;return {error:{},status:503}});
  await sendReply();
  rpc.mockResolvedValueOnce({error:{code:'40001',message:'booking_changed'}});
  await sendReply();
  const [first,second]=replyCommands();
  expect(second).toEqual(first);
  expect(screen.getByRole('textbox')).toHaveValue('Draft A');
  await sendReply();
  expect(replyCommands()[2].p_revision).toBe(2);
  expect(replyCommands()[2].p_request).not.toBe(first.p_request);
});
it('assigns a fresh request to a changed reply after a lost response',async()=>{
  await prepareReply();
  rpc.mockRejectedValueOnce(new TypeError('offline'));
  await sendReply();
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'Draft B'}});
  await sendReply();
  const [first,second]=replyCommands();
  expect(second.p_request).not.toBe(first.p_request);
  expect(second.p_body).toBe('Draft B');
});

it.each(['unchanged','transferred','denied'])('checks assignment during a slow multi-page history window (%s)',async mode=>{
  vi.useFakeTimers();
  revision=1;
  const normal=rpc.getMockImplementation()!;
  const rows=Array.from({length:201},(_,i)=>({id:club.slice(0,-3)+String(i+1).padStart(3,'0'),
    guest:true,kind:'text',body:'Guest '+i,created_at:'2026-12-21T12:00:00Z'}));
  let slow=false,checks=0,pages=0;
  rpc.mockImplementation(async(name,args)=>{
    if(name==='booking_support_queue_v1'&&slow&&++checks===2){
      if(mode==='denied')return {error:{code:'42501'}};
      if(mode==='transferred')return {data:{club,owner:false,agents:[],items:[
        {id:club,guest:'Lan',tour:'Day one',state:'working',revision:2,assignee:other,mine:false,canManage:false}]}};
    }
    if(name!=='booking_support_thread_v1')return normal(name,args);
    if(!slow)return {data:rows.slice(0,1)};
    pages++;
    const end=args.p_before?rows.findIndex(row=>row.id===args.p_before):rows.length;
    await new Promise(resolve=>setTimeout(resolve,4200));
    return {data:rows.slice(0,end).slice(-60)};
  });
  const view=render(<BookingSupport/>);
  try{
    await act(async()=>{});
    await act(async()=>{fireEvent.click(screen.getByText('Lotus'))});
    await act(async()=>{fireEvent.click(screen.getByText('Lan'))});
    expect(screen.getByText('Guest 0')).toBeVisible();
    fireEvent.change(screen.getByRole('textbox'),{target:{value:'Private draft'}});
    slow=true;
    await pollQueue();
    await act(()=>vi.advanceTimersByTimeAsync(15000));
    expect(checks).toBe(2);
    if(mode!=='unchanged')expect(screen.queryByRole('textbox')).toBeNull();
    await act(()=>vi.advanceTimersByTimeAsync(2000));
    if(mode==='unchanged'){
      expect(screen.getByText('Guest 200')).toBeVisible();
      expect(screen.getByRole('textbox')).toHaveValue('Private draft');
      expect(view.container.querySelectorAll('[data-find-id]')).toHaveLength(201);
      expect(pages).toBe(4);
    }else{
      expect(screen.queryByText('Guest 200')).toBeNull();
      expect(screen.queryByRole('textbox')).toBeNull();
    }
    expect(rpc.mock.calls.some(([n])=>n==='booking_support_act_v1')).toBe(false);
  }finally{view.unmount();vi.useRealTimers()}
});

it('withdraws stale commands if the revision changes during history refresh',async()=>{
  const {ticket}=await supportHandoff(false);
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'Keep this'}});
  ticket.revision++;
  const current=rpc.getMockImplementation()!;
  let finish!:()=>void;
  rpc.mockImplementation((n,a)=>n==='booking_support_thread_v1'
    ?new Promise(resolve=>{finish=()=>resolve(current(n,a))}):current(n,a));
  await pollQueue();
  expect(screen.getByText('bookingSupport.resolve')).toBeDisabled();
  expect(screen.getByRole('textbox')).toHaveValue('Keep this');
  fireEvent.submit(screen.getByRole('textbox').closest('form')!);
  expect(rpc.mock.calls.some(([name])=>name==='booking_support_act_v1')).toBe(false);
  await act(async()=>finish());
  expect(screen.getByRole('textbox')).toHaveValue('Keep this');
  await act(async()=>{fireEvent.click(screen.getByText('bookingSupport.resolve'))});
  expect(rpc.mock.calls.filter(([n])=>n==='booking_support_act_v1')).toEqual([
    ['booking_support_act_v1',expect.objectContaining({p_revision:2,p_action:'resolve'})]]);
});

it('retires a competing claim alert when the confirmed handler transfers the ticket to me',async()=>{
 const {ticket}=await supportHandoff(false,false);
 fireEvent.click(screen.getByText('bookingSupport.claim'));
 await screen.findByText('bookingSupport.claimTaken');
 await pollQueue();
 expect(screen.getByRole('alert')).toHaveTextContent('bookingSupport.claimTaken');
 Object.assign(ticket,{mine:true,assignee:club,revision:2});
 await pollQueue();
 expect(await screen.findByRole('textbox')).toHaveValue('');
 expect(screen.queryByRole('alert')).toBeNull();
 Object.assign(ticket,{mine:false,assignee:other,revision:3});
 await pollQueue();
 expect(screen.queryByRole('textbox')).toBeNull();
 expect(screen.queryByRole('alert')).toBeNull();
 expect(rpc.mock.calls.filter(([name])=>name==='booking_support_act_v1')).toHaveLength(1);
});

it('keeps a genuinely unconfirmed reply warning while the ticket remains mine',async()=>{
 await supportHandoff(false);
 fireEvent.change(screen.getByRole('textbox'),{target:{value:'Pending confirmation'}});
 rpc.mockResolvedValueOnce({error:{code:'timeout'}});
 fireEvent.click(screen.getByRole('button',{name:'bookingSupport.reply'}));
 await screen.findByText('bookingSupport.changed');
 await pollQueue();
 expect(screen.getByRole('alert')).toHaveTextContent('bookingSupport.changed');
 expect(screen.getByRole('textbox')).toHaveValue('Pending confirmation');
});
it.each(['resume','handoff','tab','reply'])('revalidates immediately after interrupted support paging (%s)',async mode=>{
  revision=1;
  const normal=rpc.getMockImplementation()!;
  const recent=Array.from({length:60},(_,i)=>({
    id:club.slice(0,-3)+String(i+10).padStart(3,'0'),guest:true,kind:'text',body:'Page '+i,created_at:'2026-12-21T12:00:00Z'
  }));
  let finish!:(value:unknown)=>void;
  let resumed=false;
  rpc.mockImplementation(async(name,args)=>{
    if(name==='booking_support_thread_v1'){
      if(args.p_before)return new Promise(done=>{finish=done});
      if(!resumed)return {data:recent};
    }
    if(resumed&&mode==='handoff'&&name==='booking_support_queue_v1')return {data:{club,owner:false,agents:[],items:[
      {id:club,guest:'Lan',tour:'Day one',state:'working',revision:2,assignee:other,mine:false,canManage:false}]}};
    return normal(name,args);
  });
  const view=render(<BookingSupport actor={club}/>);
  fireEvent.click(await screen.findByText('Lotus'));
  fireEvent.click(await screen.findByText('Lan'));
  const area=(await screen.findByText('Page 59')).closest('[data-find-id]')!.parentElement!;
  Object.defineProperties(area,{scrollHeight:{value:2000},clientHeight:{value:300}});
  area.scrollTop=130;fireEvent.scroll(area);
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'Draft A'}});
  fireEvent.click(screen.getByText('bookingSupport.older'));
  expect(finish).toBeTypeOf('function');
  const online=vi.spyOn(navigator,'onLine','get');
  try{
    if(mode==='tab')view.rerender(<BookingSupport actor={club} visible={false}/>);
    else {online.mockReturnValue(false);fireEvent(window,new Event('offline'))}
    expect(screen.queryByText('Page 59')).toBeNull();
    resumed=true;
    if(mode==='tab')view.rerender(<BookingSupport actor={club}/>);
    else {online.mockReturnValue(true);fireEvent(window,new Event('online'))}
    await screen.findByText('Test guest');
    expect(screen.queryByRole('button',{name:/bookingSupport.more/})).toBeNull();
    if(mode==='handoff')expect(screen.queryByRole('textbox')).toBeNull();
    else{
      expect(screen.getByRole('textbox')).toHaveValue('Draft A');
      expect(screen.getByRole('textbox')).toBeEnabled();
    }
    if(mode==='reply'){
      let sent!:(value:unknown)=>void;
      rpc.mockImplementationOnce(()=>new Promise(done=>{sent=done}));
      const form=screen.getByRole('textbox').closest('form')!;
      fireEvent.submit(form);
      await act(async()=>finish({data:recent}));
      expect(screen.getByRole('textbox')).toBeDisabled();
      fireEvent.submit(form);
      expect(rpc.mock.calls.filter(([n])=>n==='booking_support_act_v1')).toHaveLength(1);
      await act(async()=>sent({data:++revision}));
      expect(screen.getByRole('textbox')).toHaveValue('');
      return;
    }
    await act(async()=>finish({data:recent}));
    expect(screen.queryByText('Page 59')).toBeNull();
    expect(screen.getByText('Test guest')).toBeVisible();
    expect(rpc.mock.calls.some(([name])=>name==='booking_support_act_v1')).toBe(false);
  }finally{online.mockRestore()}
});

it.each([false,true])('requires fresh club access after history restore, embedded %s',async embedded=>{
 const access=embedded?vi.fn():undefined;
 render(<BookingSupport onAccess={access}/>);
 fireEvent.click(await screen.findByText('Lotus'));
 fireEvent.click(await screen.findByText('Lan'));
 await screen.findByText('Test guest');
 rpc.mockClear();
 fireEvent(window,new PageTransitionEvent('pageshow',{persisted:false}));
 expect(rpc).not.toHaveBeenCalled();
 fireEvent(window,new PageTransitionEvent('pagehide',{persisted:true}));
 expect(screen.queryByText('Test guest')).toBeNull();
 expect(screen.queryByText('Lan')).toBeNull();
 fireEvent(window,new Event('online'));
 expect(rpc).not.toHaveBeenCalled();
 let finish!:(result:unknown)=>void;
 rpc.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
 fireEvent(window,new PageTransitionEvent('pageshow',{persisted:true}));
 expect(rpc.mock.calls.map(([name])=>name)).toEqual(['booking_support_clubs_v1']);
 expect(screen.queryByText('Lotus')).toBeNull();
 await act(async()=>finish({data:[{id:other,name:'River',owner:false}]}));
 expect(await screen.findByText('bookingSupport.chooseClub')).toBeVisible();
 expect(screen.getByText('River')).toHaveAttribute('aria-pressed','false');
 expect(screen.queryByText('Test guest')).toBeNull();
 expect(rpc).toHaveBeenCalledTimes(1);
});
it.each(['button','browser'])('returns to the same filtered ticket after reorder via %s Back',async mode=>{
 const original=rpc.getMockImplementation()!;
 let reordered=false;
 rpc.mockImplementation(async(name,args)=>{
   const result=await original(name,args);
   if(name==='booking_support_queue_v1'){
     const second={...result.data.items[0],id:other,guest:'Lan B'};
     if(reordered)result.data.items.unshift(second);
     else result.data.items.push(second);
   }
   return result;
 });
 let goBack!:()=>void;
 function BackControl(){
   const navigate=useNavigate();
   goBack=()=>navigate(-1);
   return null;
 }
 const scroll=vi.spyOn(window,'scrollBy').mockImplementation(()=>{});
 const box=vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(function(this:HTMLElement){
   return {top:this.matches('button')&&this.textContent?.includes('Lan B')?(reordered?130:330):0} as DOMRect;
 });
 try{
   render(<><BackControl/><BookingSupport/></>);
   fireEvent.click(await screen.findByText('Lotus'));
   fireEvent.change(await screen.findByRole('searchbox'),{target:{value:'lan'}});
   fireEvent.click(screen.getByText('Lan B'));
   await screen.findByText('Test guest');
   reordered=true;
   await act(async()=>{window.dispatchEvent(new Event('online'))});
   if(mode==='button')fireEvent.click(screen.getByRole('button',{name:'common.back'}));
   else act(()=>goBack());
   await waitFor(()=>expect(screen.getByRole('searchbox')).toHaveValue('lan'));
   await waitFor(()=>expect(screen.getByText('Lan B').closest('button')).toHaveFocus());
   await waitFor(()=>expect(scroll).toHaveBeenCalledWith(0,-200));
   expect(rpc.mock.calls.some(([name])=>name==='booking_support_act_v1')).toBe(false);
 }finally{scroll.mockRestore();box.mockRestore()}
});
it('keeps the current staff draft on browser Back without putting ticket data in history',async()=>{
 revision=1;
 let goBack!:()=>void;
 let state:unknown;
 function Controls(){
   const navigate=useNavigate();
   goBack=()=>navigate(-1);
   state=useLocation().state;
   return null;
 }
 render(<><Controls/><BookingSupport/></>);
 fireEvent.click(await screen.findByText('Lotus'));
 fireEvent.click(await screen.findByText('Lan'));
 const field=await screen.findByRole('textbox');
 fireEvent.change(field,{target:{value:'Chờ kiểm tra'}});
 expect(state).toEqual({supportVisit:expect.any(String)});
 expect(JSON.stringify(state)).not.toContain(club);
 act(()=>goBack());
 await screen.findByRole('searchbox');
 fireEvent.click(screen.getByText('Lan'));
 expect(await screen.findByRole('textbox')).toHaveValue('Chờ kiểm tra');
 expect(rpc.mock.calls.some(([name])=>name==='booking_support_act_v1')).toBe(false);
});
