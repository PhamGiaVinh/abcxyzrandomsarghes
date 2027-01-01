import {TaskWorkspace} from './ClubTasks';
import {WorkDraftScope,useWorkDraftScope} from './WorkDraftScope';
import {FEATURES} from '@/lib/featureFlags';
import {act,render as mount,screen,fireEvent,waitFor} from '@testing-library/react';
import {it,expect,vi,beforeEach} from 'vitest';
import {WorkChat} from './WorkChat';
import {MemoryRouter,useLocation,useNavigate} from 'react-router-dom';
const render=(ui:React.ReactElement)=>mount(ui,{wrapper:MemoryRouter});
const h=vi.hoisted(()=>({rpc:vi.fn(),removeChannel:vi.fn(),signal:(_event:{new:{club_id:string}})=>{}}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{...h,channel:()=>({on:(_event:string,_opts:unknown,signal:typeof h.signal)=>{h.signal=signal;return {subscribe:()=>({})}}})}}));
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string)=>key})}));
vi.mock('@/lib/featureFlags',()=>({FEATURES:{clubTasks:true}}));
const key='dm:peer';
const page=[{seq:1,body:'Only A',mine:false,name:'An',request:null,sent_at:'2026-12-29'}];
beforeEach(()=>{
 h.rpc.mockReset().mockImplementation(async(name,args)=>{
  if(name==='work_inbox_v1')return {data:[{key,label:'An '+args.p_club,writable:true,last:null,canAssign:false,unread:1}]};
  if(name==='work_page_v1')return {data:args.p_club==='A'?page:[]};
  return {error:'timeout'};
 });
});
it('clears the previous club and does not migrate drafts or task authority',async()=>{
 const view=render(<WorkChat club="A" actor="one"/>);
 fireEvent.click(await screen.findByText('An A'));
 await screen.findByText('Only A');
 expect(screen.queryByLabelText('clubTasks.create')).toBeNull();
 fireEvent.change(screen.getByRole('textbox'),{target:{value:'private draft'}});
 view.rerender(<WorkChat club="B" actor="one"/>);
 expect(screen.queryByText('Only A')).toBeNull();
 const nextClub=await screen.findByText('An B');
 await act(async()=>{fireEvent.click(nextClub)});
 expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('');
 expect(h.removeChannel).toHaveBeenCalled();
});
it('retains the same request ID for retries and sends no read receipt without visibility',async()=>{
 render(<WorkChat club="A" actor="one"/>);
 fireEvent.click(await screen.findByText('An A'));
 await screen.findByText('Only A');
 fireEvent.change(screen.getByRole('textbox'),{target:{value:'handover'}});
 fireEvent.click(screen.getByLabelText('workChat.send'));
 await screen.findByRole('alert');
 fireEvent.click(screen.getByLabelText('workChat.send'));
 await waitFor(()=>expect(h.rpc.mock.calls.filter(([n])=>n==='work_send_v1')).toHaveLength(2));
 const writes=h.rpc.mock.calls.filter(([n])=>n==='work_send_v1');
 expect(writes[0]).toEqual(writes[1]);
 expect(h.rpc.mock.calls.some(([n])=>n==='work_seen_v1')).toBe(false);
});
const recent=Array.from({length:60},(_,i)=>({...page[0],seq:101+i,body:'Shift '+i}));
async function search(){
  const view=render(<WorkChat club="A" actor="one"/>);
  fireEvent.click(await screen.findByText('An A'));
  await screen.findByText('Shift 59');
  fireEvent.click(screen.getByLabelText('threadFind.open'));
  const input=screen.getByRole('searchbox');
  fireEvent.change(input,{target:{value:'ban giao ca'}});
  fireEvent.keyDown(input,{key:'Enter'});
  return view;
}
it('searches older work pages locally under the current club and never sends the term',async()=>{
  Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:vi.fn()});
  h.rpc.mockResolvedValueOnce({data:[{key,label:'An A',writable:true,last:null,canAssign:false,unread:1}]})
   .mockResolvedValueOnce({data:recent})
   .mockResolvedValueOnce({data:[{...page[0],body:'Bàn giao ca tối'}]});
  const view=await search();
  await waitFor(()=>expect(document.querySelector('[data-found]')).toHaveTextContent('Bàn giao ca tối'));
  expect(h.rpc.mock.calls.at(-1)).toEqual(['work_page_v1',{p_club:'A',p_key:key,p_before:101}]);
  expect(JSON.stringify(h.rpc.mock.calls)).not.toContain('ban giao ca');
  expect(h.rpc.mock.calls.some(([n])=>n==='work_seen_v1')).toBe(false);
  view.rerender(<WorkChat club="B" actor="one"/>);
  expect(screen.queryByText('Bàn giao ca tối')).toBeNull();
  expect(screen.queryByRole('searchbox')).toBeNull();
  await screen.findByText('An B');
});
it('clears the search and work history on revoked access while paging',async()=>{
  h.rpc.mockResolvedValueOnce({data:[{key,label:'An A',writable:true,last:null,canAssign:false,unread:1}]})
    .mockResolvedValueOnce({data:recent}).mockResolvedValueOnce({error:{code:'42501'}});
  await search();
  await screen.findByText('clubTasks.retry');
  expect(screen.queryByText('Shift 59')).toBeNull();
  expect(screen.queryByRole('searchbox')).toBeNull();
});
it('does not accept duplicate or out-of-cursor rows from a work history page',async()=>{
  h.rpc.mockResolvedValueOnce({data:[{key,label:'An A',writable:true,last:null,canAssign:false,unread:1}]})
    .mockResolvedValueOnce({data:recent}).mockResolvedValueOnce({data:[recent[1],recent[1]]});
  await search();
  await screen.findByText('clubTasks.retry');
  expect(screen.queryByText('Shift 1')).toBeNull();
});

it('finishes the history page and then reads new messages when an inbox refresh overlaps',async()=>{
  let finish!:(reply:unknown)=>void;
  const inbox={data:[{key,label:'An A',writable:true,last:null,canAssign:false,unread:1}]};
  h.rpc.mockResolvedValueOnce(inbox).mockResolvedValueOnce({data:recent})
    .mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}))
    .mockResolvedValueOnce(inbox)
    .mockResolvedValueOnce({data:[...recent.slice(1),{...page[0],seq:161,body:'New shift'}]});
  await search();
  await act(async()=>{window.dispatchEvent(new Event('online'))});
  expect(h.rpc.mock.calls.filter(([name])=>name==='work_page_v1')).toHaveLength(2);
  await act(async()=>finish({data:[{...page[0],body:'Bàn giao ca tối'}]}));
  await screen.findByText('New shift');
  await waitFor(()=>expect(document.querySelector('[data-found]')).toHaveTextContent('Bàn giao ca tối'));
  expect(h.rpc.mock.calls.filter(([name])=>name==='work_page_v1')).toHaveLength(3);
});

it("separates notices and discussions, preserving a draft without showing a hidden thread",async()=>{
  const base={writable:true,last:null,canAssign:false,unread:0};
  h.rpc.mockResolvedValueOnce({data:[{...base,key,label:'Peer'},{...base,key:'notice',label:'Official',writable:false}]});
  const panel=(section:'notice'|'exchange'|'hidden')=><WorkChat actor="one" club="A" section={section}
    beforeRooms={section==='notice'?<p>Assigned tables</p>:null}/>;
  const view=render(panel('exchange'));
  fireEvent.click(await screen.findByText('Peer'));
  await screen.findByText('Only A');
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'draft'}});
  view.rerender(panel('notice'));
  expect(screen.queryByText('Peer')).toBeNull();
  expect(screen.getByText('Assigned tables')).toBeVisible();
  fireEvent.click(screen.getByText('workChat.notice'));
  await screen.findByText('Only A');
  expect(screen.queryByText('Assigned tables')).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
  view.rerender(panel('hidden'));
  expect(screen.queryByText('Only A')).toBeNull();
  view.rerender(panel('exchange'));
  fireEvent.click(screen.getByText('Peer'));
  await screen.findByText('Only A');
  expect(screen.getByRole('textbox')).toHaveValue('draft');
});

async function draftThread(){
  const view=render(<WorkChat club="A" actor="one"/>);
  fireEvent.click(await screen.findByText('An A'));
  await screen.findByText('Only A');
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'handover'}});
  return view;
}
it('hides a timed out inbox and restores an unsent draft only after revalidation',async()=>{
  const view=await draftThread();
  vi.useFakeTimers();
  try {
    let settle!:(r:unknown)=>void;
    h.rpc.mockImplementationOnce(()=>new Promise(resolve=>{settle=resolve}));
    fireEvent(window,new Event('online'));
    await act(async()=>{await vi.advanceTimersByTimeAsync(12000)});
    expect(screen.queryByText('Only A')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    await act(async()=>{settle({data:[]})});
    await act(async()=>{fireEvent.click(screen.getByText('clubTasks.retry'))});
    expect(screen.getByRole('textbox')).toHaveValue('handover');
  } finally {view.unmount();vi.useRealTimers()}
});
it.each([0,503,403])('revalidates drafts on HTTP status %s and clears them on access denial',async status=>{
  await draftThread();
  h.rpc.mockResolvedValueOnce({status,error:{code:status===403?'42501':''}});
  fireEvent(window,new Event('online'));
  fireEvent.click(await screen.findByText('clubTasks.retry'));
  if(status===403) fireEvent.click(await screen.findByText('An A'));
  expect(await screen.findByRole('textbox')).toHaveValue(status===403?'':'handover');
});
it('expires a hung send and permits only a manual retry of the same request',async()=>{
  const view=await draftThread();
  vi.useFakeTimers();
  try {
    h.rpc.mockImplementationOnce(()=>new Promise(()=>{}));
    fireEvent.click(screen.getByLabelText('workChat.send'));
    await act(async()=>{await vi.advanceTimersByTimeAsync(12000)});
    expect(screen.getByRole('alert')).toBeVisible();
    expect(screen.getByRole('textbox')).toBeEnabled();
    const sent=()=>h.rpc.mock.calls.filter(([n])=>n==='work_send_v1');
    expect(sent()).toHaveLength(1);
    await act(async()=>{fireEvent.click(screen.getByLabelText('workChat.send'))});
    expect(sent()).toHaveLength(2);
    expect(sent()[1]).toEqual(sent()[0]);
  } finally {view.unmount();vi.useRealTimers()}
});

it('does not restore a draft after write permission is lost and later reassigned',async()=>{
  await draftThread();
  h.rpc.mockResolvedValueOnce({data:[{key,label:'An A',writable:false,last:null,canAssign:false,unread:0}]});
  await act(async()=>{fireEvent(window,new Event('online'))});
  expect(screen.queryByRole('textbox')).toBeNull();
  await act(async()=>{fireEvent(window,new Event('online'))});
  expect(screen.getByRole('textbox')).toHaveValue('');
});
it('reconciles an accepted send after the reply times out without a second send',async()=>{
  const view=await draftThread();
  vi.useFakeTimers();
  try {
    h.rpc.mockImplementationOnce(()=>new Promise(()=>{}));
    fireEvent.click(screen.getByLabelText('workChat.send'));
    const request=h.rpc.mock.calls.find(([n])=>n==='work_send_v1')![1].p_request;
    h.rpc.mockResolvedValueOnce({data:[...page,{...page[0],seq:2,mine:true,request,body:'handover'}]});
    await act(async()=>{await vi.advanceTimersByTimeAsync(12000)});
    expect(screen.getByRole('textbox')).toHaveValue('');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('handover')).toBeVisible();
    expect(h.rpc.mock.calls.filter(([n])=>n==='work_send_v1')).toHaveLength(1);
  } finally {view.unmount();vi.useRealTimers()}
});

const inboxA={data:[{key,label:'An A',writable:true,last:null,canAssign:false,unread:1}]};
const burst=Array.from({length:121},(_,i)=>({...page[0],seq:170+i*2,body:'Burst '+i}));

it('bridges a burst larger than two pages while reading earlier messages',async()=>{
  const all=[...recent,...burst];
  h.rpc.mockResolvedValueOnce(inboxA).mockResolvedValueOnce({data:recent})
    .mockResolvedValueOnce(inboxA).mockImplementation(async(name,args)=>{
      if(name!=='work_page_v1')throw Error('unexpected call');
      return {data:all.filter(m=>!args.p_before||m.seq<args.p_before).slice(-60)};
    });
  render(<WorkChat club="A" actor="one"/>);
  fireEvent.click(await screen.findByText('An A'));
  const first=await screen.findByText('Shift 0');
  const history=first.closest('[data-find-id]')!.parentElement!;
  Object.defineProperties(history,{scrollHeight:{value:1200},clientHeight:{value:320}});
  history.scrollTop=120;
  fireEvent.scroll(history);
  await act(async()=>window.dispatchEvent(new Event('online')));
  await screen.findByText('Burst 120');
  expect(screen.getByText('Shift 0')).toBe(first);
  expect(history.scrollTop).toBe(120);
  expect(Array.from(history.querySelectorAll('[data-find-id]'),el=>Number(el.getAttribute('data-find-id'))))
    .toEqual(all.map(m=>m.seq));
  expect(screen.getByText('bookingSupport.more')).toBeVisible();
  expect(h.rpc.mock.calls.filter(([n])=>n==='work_page_v1').map(([,a])=>a.p_before))
    .toEqual([null,null,292,172]);
});

it('ignores a previously queued visibility observation after a club change',async()=>{
  let fire!:()=>void;
  vi.stubGlobal('IntersectionObserver',class {
    constructor(callback:(entries:unknown[])=>void){fire=()=>callback([{isIntersecting:true,intersectionRatio:1}])}
    observe(){} disconnect(){}
  });
  try{
    const view=await draftThread();
    view.rerender(<WorkChat club="B" actor="one"/>);
    await screen.findByText('An B');
    await act(async()=>{fire()});
    expect(h.rpc.mock.calls.filter(([n])=>n==='work_seen_v1')).toHaveLength(0);
  }finally{vi.unstubAllGlobals()}
});

it('resizes the work chat to the visible keyboard viewport and removes listeners on back',async()=>{
  const vp=Object.assign(new EventTarget(),{height:581,offsetTop:12});
  vi.stubGlobal('visualViewport',vp);
  try{
    await draftThread();
    const root=screen.getByRole('textbox').closest('[data-work-thread]');
    expect(root).toHaveStyle({'--thread-height':'581px','--thread-top':'12px'});
    vp.height=300;vp.offsetTop=18;
    vp.dispatchEvent(new Event('resize'));
    expect(root).toHaveStyle({'--thread-height':'300px','--thread-top':'18px'});
    fireEvent.click(screen.getByText('An A'));
    vp.height=600;vp.dispatchEvent(new Event('resize'));
    expect(root).toHaveStyle({'--thread-height':'300px'});
  }finally{vi.unstubAllGlobals()}
});

it.each(['page','send'])('discards the room draft and requires a fresh inbox after %s denial',async action=>{
  await draftThread();
  if(action==='page')h.rpc.mockResolvedValueOnce({data:[{key,label:'An A',writable:true,last:null,canAssign:false,unread:0}]});
  h.rpc.mockResolvedValueOnce(action==='page'?{error:{code:'42501'}}:{status:403,error:{}});
  await act(async()=>{
    if(action==='page')fireEvent(window,new Event('online'));
    else fireEvent.click(screen.getByLabelText('workChat.send'));
  });
  expect(screen.queryByText('Only A')).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(await screen.findByText('clubTasks.retry'));
  await screen.findByText('An A');
  expect(h.rpc.mock.calls.at(-1)?.[0]).toBe('work_inbox_v1');
  fireEvent.click(await screen.findByText('An A'));
  expect(await screen.findByRole('textbox')).toHaveValue('');
});

it('drops the draft when the server rejects a read receipt',async()=>{
  let fire!:()=>void;
  vi.stubGlobal('IntersectionObserver',class {
    constructor(cb:(v:{isIntersecting:boolean;intersectionRatio:number}[])=>void){fire=()=>cb([{isIntersecting:true,intersectionRatio:1}])}
    observe(){} disconnect(){}
  });
  try{
    await draftThread();
    h.rpc.mockResolvedValueOnce({status:401,error:{}});
    await act(async()=>{fire()});
    expect(screen.queryByText('Only A')).toBeNull();
    fireEvent.click(await screen.findByText('clubTasks.retry'));
    fireEvent.click(await screen.findByText('An A'));
    expect(await screen.findByRole('textbox')).toHaveValue('');
  }finally{vi.unstubAllGlobals()}
});

it('ignores a preview requested before access was revoked',async()=>{
  await draftThread();
  let settle!:(r:unknown)=>void;
  h.rpc.mockImplementationOnce(()=>new Promise(resolve=>{settle=resolve}))
    .mockResolvedValueOnce({error:{code:'42501'}});
  fireEvent(window,new Event('online'));
  fireEvent.click(screen.getByLabelText('workChat.send'));
  await screen.findByText('clubTasks.retry');
  await act(async()=>{settle({data:[{key,label:'An A',writable:true,last:'Stale preview',canAssign:false,unread:0}]})});
  expect(screen.queryByText('Stale preview')).toBeNull();
  expect(screen.getByText('clubTasks.retry')).toBeVisible();
});

it.each([false,true])('restores a reading anchor only after revalidating membership (removed=%s)',async removed=>{
  const all=[...recent,...burst];
  h.rpc.mockResolvedValueOnce(inboxA).mockResolvedValueOnce({data:recent})
    .mockResolvedValueOnce(removed?{data:[]}:inboxA).mockImplementation(async(name,args)=>{
      if(name==='work_inbox_v1')return inboxA;
      return {data:all.filter(m=>!args.p_before||m.seq<args.p_before).slice(-60)};
    });
  render(<WorkChat club="A" actor="one"/>);
  fireEvent.click(await screen.findByText('An A'));
  const first=(await screen.findByText('Shift 0')).closest<HTMLElement>('[data-find-id]')!;
  const history=first.parentElement!;
  Object.defineProperties(history,{scrollHeight:{value:1200},clientHeight:{value:320}});
  history.querySelectorAll('[data-find-id]').forEach((row,i)=>{
    vi.spyOn(row,'getBoundingClientRect').mockReturnValue({top:i*80-18,bottom:i*80+62} as DOMRect);
  });
  history.scrollTop=18;
  fireEvent.scroll(history);
  try{
    vi.stubGlobal('navigator',{onLine:false});
    fireEvent(window,new Event('offline'));
    expect(screen.queryByText('Shift 0')).toBeNull();
    vi.unstubAllGlobals();
    await act(async()=>{fireEvent(window,new Event('online'))});
    if(removed){
      expect(h.rpc.mock.calls.filter(([n])=>n==='work_page_v1')).toHaveLength(1);
      await act(async()=>{fireEvent(window,new Event('online'))});
      fireEvent.click(await screen.findByText('An A'));
    }
    const last=await screen.findByText('Burst 120');
    expect(!!screen.queryByText('Shift 0')).toBe(!removed);
    if(!removed){
      expect(last.closest('[data-thread-history]')!.scrollTop).toBe(18);
      expect(screen.getByText('bookingSupport.more')).toBeVisible();
    }
  }finally{vi.unstubAllGlobals()}
});

function Navigation(){
  const nav=useNavigate(),location=useLocation();
  return <>
    <button onClick={()=>nav(-1)}>System back</button>
    <button onClick={()=>nav(1)}>System forward</button>
    <output>{location.pathname+location.search+location.hash}</output>
    <span data-testid="state">{JSON.stringify(location.state)}</span>
  </>;
}
it('uses system back to return to the tapped row without publishing the room key',async()=>{
  mount(<MemoryRouter initialEntries={['/staff','/staff/messages?view=exchange#work']} initialIndex={1}>
    <Navigation/><WorkChat club="A" actor="one"/>
  </MemoryRouter>);
  const row=await screen.findByText('An A');
  fireEvent.click(row);
  await screen.findByText('Only A');
  expect(screen.getByTestId('state').textContent).not.toContain(key);
  fireEvent.click(screen.getByText('System back'));
  expect(screen.getByRole('status')).toHaveTextContent('/staff/messages?view=exchange#work');
  expect(screen.queryByText('Only A')).toBeNull();
  await waitFor(()=>expect(screen.getByText('An A').closest('button')).toHaveFocus());
  fireEvent.click(screen.getByText('System forward'));
  await screen.findByText('Only A');
  fireEvent.click(screen.getByText('An A'));
  expect(screen.queryByText('Only A')).toBeNull();
  fireEvent.click(screen.getByText('System back'));
  expect(screen.getByRole('status').textContent).toBe('/staff');
});

it('coalesces a signal burst and reads one fresh inbox after the active read',async()=>{
 let finish!:(v:unknown)=>void;
 h.rpc.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
 render(<WorkChat club="A" actor="one"/>);
 act(()=>{
   for(let i=0;i<60;i++)h.signal({new:{club_id:'A'}});
   h.signal({new:{club_id:'B'}});
 });
 expect(h.rpc).toHaveBeenCalledTimes(1);
 await act(async()=>{finish({data:[]})});
 expect(screen.getByText('An A')).toBeVisible();
 expect(h.rpc).toHaveBeenCalledTimes(2);
});
it('never lets queued signals supersede an inbox permission denial',async()=>{
 await draftThread();
 let finish!:(v:unknown)=>void;
 h.rpc.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
 act(()=>{for(let i=0;i<5;i++)h.signal({new:{club_id:'A'}})});
 await act(async()=>{finish({error:{code:'42501'}})});
 expect(screen.queryByText('Only A')).toBeNull();
 fireEvent.click(screen.getByText('clubTasks.retry'));
 fireEvent.click(await screen.findByText('An A'));
 expect(await screen.findByRole('textbox')).toHaveValue('');
});
it('invalidates a busy inbox on network loss and revalidates on reconnect without waiting',async()=>{
 await draftThread();
 let finish!:(v:unknown)=>void;
 h.rpc.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
 const network=vi.spyOn(navigator,'onLine','get');
 try{
   act(()=>{h.signal({new:{club_id:'A'}});h.signal({new:{club_id:'A'}})});
   network.mockReturnValue(false);
   fireEvent(window,new Event('offline'));
   expect(screen.queryByText('Only A')).toBeNull();
   network.mockReturnValue(true);
   await act(async()=>{fireEvent(window,new Event('online'))});
   expect(screen.getByRole('textbox')).toHaveValue('handover');
   const count=h.rpc.mock.calls.length;
   await act(async()=>{finish({data:[]})});
   expect(h.rpc).toHaveBeenCalledTimes(count);
   expect(screen.getByRole('textbox')).toHaveValue('handover');
 }finally{network.mockRestore()}
});
it('honors a pending read denial even after a same-thread observer refresh',async()=>{
 let fire!:()=>void;
 vi.stubGlobal('IntersectionObserver',class {
   constructor(cb:(v:{isIntersecting:boolean;intersectionRatio:number}[])=>void){fire=()=>cb([{isIntersecting:true,intersectionRatio:1}])}
   observe(){} disconnect(){}
 });
 try{
   await draftThread();
   let finish!:(v:unknown)=>void;
   h.rpc.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
   act(()=>fire());
   await act(async()=>{h.signal({new:{club_id:'A'}})});
   await act(async()=>{finish({status:403,error:{}})});
   expect(screen.queryByText('Only A')).toBeNull();
   expect(screen.getByText('clubTasks.retry')).toBeVisible();
 }finally{vi.unstubAllGlobals()}
});

it('acknowledges the visible coworker message only, never a later own reply', async()=>{
 const normal=h.rpc.getMockImplementation()!;
 h.rpc.mockImplementation(async(n,args)=>n==='work_page_v1'
  ? {data:[...page,{...page[0],mine:true,seq:2,body:'Other device'}]}
  : n==='work_seen_v1'?{data:1}:normal(n,args));
 let notify!:(events:{isIntersecting:boolean;intersectionRatio:number}[])=>void;
 let target:Element|undefined;
 vi.stubGlobal('IntersectionObserver',class {
  constructor(cb:typeof notify,options:IntersectionObserverInit){expect(options.threshold).toBe(0.5);notify=cb}
  observe(node:Element){target=node}
  disconnect(){}
 });
 try {
  render(<WorkChat club="A" actor="one"/>);
  fireEvent.click(await screen.findByText('An A'));
  await screen.findByText('Other device');
  expect(target?.closest('[data-find-id]')).toHaveAttribute('data-find-id','1');
  await act(async()=>notify([{isIntersecting:true,intersectionRatio:1},{isIntersecting:false,intersectionRatio:0}]));
  await act(async()=>notify([{isIntersecting:true,intersectionRatio:0}]));
  await act(async()=>notify([{isIntersecting:true,intersectionRatio:0.49}]));
  expect(h.rpc.mock.calls.filter(([n])=>n==='work_seen_v1')).toHaveLength(0);
  await act(async()=>notify([{isIntersecting:true,intersectionRatio:1}]));
  await act(async()=>notify([{isIntersecting:true,intersectionRatio:1}]));
  expect(h.rpc.mock.calls.filter(([n])=>n==='work_seen_v1')).toEqual([
   ['work_seen_v1',{p_club:'A',p_key:key,p_seq:1}]
  ]);
 } finally {vi.unstubAllGlobals()}
});

async function resumeDuringSend(){
  await draftThread();
  let finish!:(response:unknown)=>void;
  h.rpc.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
  fireEvent.click(screen.getByLabelText('workChat.send'));
  const hide=vi.spyOn(document,'hidden','get');
  try{
    hide.mockReturnValue(true);
    fireEvent(document,new Event('visibilitychange'));
    expect(screen.queryByRole('textbox')).toBeNull();
    hide.mockReturnValue(false);
    fireEvent(document,new Event('visibilitychange'));
    await screen.findByText('Only A');
  }finally{hide.mockRestore()}
  return async(response:unknown)=>act(async()=>{finish(response)});
}

it('keeps one pending work send across a background round trip and clears the remounted composer on confirmation',async()=>{
  const finish=await resumeDuringSend();
  expect(screen.getByRole('textbox')).toBeDisabled();
  fireEvent.click(screen.getByLabelText('workChat.send'));
  expect(h.rpc.mock.calls.filter(([n])=>n==='work_send_v1')).toHaveLength(1);
  await finish({data:2});
  expect(screen.getByRole('textbox')).toHaveValue('');
  expect(screen.getByRole('textbox')).toBeEnabled();
  expect(screen.getByLabelText('workChat.send')).toBeDisabled();
});

it('keeps the original request for manual retry when the remounted work send loses its response',async()=>{
  const finish=await resumeDuringSend();
  await finish({error:'offline',status:0});
  expect(screen.getByRole('alert')).toBeVisible();
  expect(screen.getByRole('textbox')).toHaveValue('handover');
  const writes=()=>h.rpc.mock.calls.filter(([n])=>n==='work_send_v1');
  expect(writes()).toHaveLength(1);
  h.rpc.mockResolvedValueOnce({data:2});
  await act(async()=>{fireEvent.click(screen.getByLabelText('workChat.send'))});
  expect(writes()).toHaveLength(2);
  expect(writes()[1]).toEqual(writes()[0]);
  expect(screen.getByRole('textbox')).toHaveValue('');
});

it('closes the remounted room if the pending work send is denied',async()=>{
  const finish=await resumeDuringSend();
  await finish({error:{code:'42501'}});
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByText('Only A')).toBeNull();
  expect(screen.getByText('clubTasks.retry')).toBeVisible();
});

it('a receipt can settle a background send before its RPC, without clearing the next draft',async()=>{
  const finish=await resumeDuringSend();
  const request=h.rpc.mock.calls.find(([n])=>n==='work_send_v1')![1].p_request;
  h.rpc.mockResolvedValueOnce(inboxA).mockResolvedValueOnce({data:[...page,{...page[0],seq:2,mine:true,request,body:'handover'}]});
  await act(async()=>h.signal({new:{club_id:'A'}}));
  expect(screen.getByRole('textbox')).toHaveValue('');
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'next draft'}});
  await finish({error:'no response',status:0});
  expect(screen.getByRole('textbox')).toHaveValue('next draft');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(h.rpc.mock.calls.filter(([n])=>n==='work_send_v1')).toHaveLength(1);
});

it('removes a denied room from the inbox without closing a different active room',async()=>{
  h.rpc.mockResolvedValueOnce({data:[...inboxA.data,{...inboxA.data[0],key:'dm:other',label:'Other'}]});
  await draftThread();
  let finish!:(response:unknown)=>void;
  h.rpc.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
  fireEvent.click(screen.getByLabelText('workChat.send'));
  fireEvent.click(screen.getByText('An A'));
  fireEvent.click(await screen.findByText('Other'));
  await screen.findByText('Only A');
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'other draft'}});
  await act(async()=>finish({error:{code:'42501'}}));
  expect(screen.getByRole('textbox')).toHaveValue('other draft');
  fireEvent.click(screen.getByText('Other'));
  await waitFor(()=>expect(screen.queryByRole('textbox')).toBeNull());
  expect(screen.queryByText('An A')).toBeNull();
  expect(screen.getByText('Other')).toBeVisible();
});

it('remembers the start of an exact page through the next inbox refresh',async()=>{
 const inbox={data:[{key,label:'An A',writable:true,last:null,canAssign:false,unread:1}]};
 h.rpc.mockResolvedValueOnce(inbox).mockResolvedValueOnce({data:recent})
   .mockResolvedValueOnce({data:[]}).mockResolvedValueOnce(inbox)
   .mockResolvedValueOnce({data:recent.map(m=>m.seq===160?{...m,body:'refreshed'}:m)});
 render(<WorkChat club="A" actor="one"/>);
 fireEvent.click(await screen.findByText('An A'));
 fireEvent.click(await screen.findByText('bookingSupport.older'));
 await waitFor(()=>expect(screen.queryByText('bookingSupport.older')).toBeNull());
 act(()=>h.signal({new:{club_id:'A'}}));
 await screen.findByText('refreshed');
 expect(screen.queryByText('bookingSupport.older')).toBeNull();
 expect(screen.getByText('threadFind.end')).toBeVisible();
 expect(screen.queryByText('bookingSupport.more')).toBeNull();
});

it('checks room access and restores the source task after app switching',async()=>{
 const club='00000000-0000-4000-8000-000000000001';
 let allowed=true;
 h.rpc.mockImplementation(async name=>{
  if(name==='work_inbox_v1')return {data:[{key,label:'An A',writable:true,last:null,canAssign:allowed,unread:1}]};
  if(name==='work_page_v1')return {data:page};
  if(name==='club_task_board_v1')return {data:{club,owner:false,tasks:[],people:[{id:club,user:club,dept:'service',name:'Mai',leads:[]}]}};
  return {error:'unexpected'};
 });
 render(<WorkChat club={club} actor="one"/>);
 fireEvent.click(await screen.findByText('An A'));
 fireEvent.click(await screen.findByLabelText('clubTasks.create'));
 fireEvent.click(await screen.findByText('clubTasks.create'));
 fireEvent.change(screen.getByLabelText('clubTasks.description'),{target:{value:'Check seats'}});
 const hidden=vi.spyOn(document,'hidden','get');
 try{
  for(allowed of [true,false]){
   hidden.mockReturnValue(true);fireEvent(document,new Event('visibilitychange'));
   expect(screen.queryByDisplayValue('Check seats')).toBeNull();
   hidden.mockReturnValue(false);fireEvent(document,new Event('visibilitychange'));
   await screen.findByText('Only A');
   if(allowed)expect(await screen.findByDisplayValue('Check seats')).toBeVisible();
   else expect(screen.queryByLabelText('clubTasks.description')).toBeNull();
  }
  expect(h.rpc.mock.calls.some(([name])=>name==='club_task_create_v2')).toBe(false);
 }finally{hidden.mockRestore()}
});

it('quotes only the chosen room sequence, restores the draft and retries with the same request',async()=>{
 Object.assign(FEATURES,{workChatReplies:true});
 const normal=h.rpc.getMockImplementation()!;
 h.rpc.mockImplementation(async(name,args)=>{
  if(name==='work_page_v2')return {data:[{...page[0],seq:91,reply:{seq:2,name:'Minh',mine:false,body:'Older excerpt'}}]};
  if(name==='work_reply_v1')return {error:'timeout'};
  return normal(name,args);
 });
 const view=render(<WorkChat club="A" actor="one"/>);
 const hidden=vi.spyOn(document,'hidden','get');
 try{
  fireEvent.click(await screen.findByText('An A'));
  await screen.findByText('Older excerpt');
  fireEvent.click(screen.getByLabelText('chatReply.reply'));
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'My response'}});
  hidden.mockReturnValue(true);fireEvent(document,new Event('visibilitychange'));
  expect(screen.queryByText('Older excerpt')).toBeNull();
  hidden.mockReturnValue(false);fireEvent(document,new Event('visibilitychange'));
  await screen.findByText('Older excerpt');
  expect(screen.getByLabelText('chatReply.reply')).toHaveAttribute('aria-pressed','true');
  fireEvent.click(screen.getByLabelText('workChat.send'));
  await screen.findByRole('alert');
  fireEvent.click(screen.getByLabelText('workChat.send'));
  await waitFor(()=>expect(h.rpc.mock.calls.filter(([name])=>name==='work_reply_v1')).toHaveLength(2));
  const writes=h.rpc.mock.calls.filter(([name])=>name==='work_reply_v1');
  expect(writes[0]).toEqual(['work_reply_v1',{p_club:'A',p_key:key,p_source:91,p_body:'My response',p_request:expect.any(String)}]);
  expect(writes[1]).toEqual(writes[0]);
  expect(h.rpc.mock.calls.some(([name])=>name==='work_send_v1')).toBe(false);
  view.rerender(<WorkChat club="B" actor="one"/>);
  expect(screen.queryByText('Older excerpt')).toBeNull();
  expect(screen.queryByLabelText('chatReply.cancel')).toBeNull();
 }finally{hidden.mockRestore();view.unmount();Object.assign(FEATURES,{workChatReplies:false})}
});
it('cancels the reply while preserving the body and submits an ordinary work message',async()=>{
 Object.assign(FEATURES,{workChatReplies:true});
 const normal=h.rpc.getMockImplementation()!;
 h.rpc.mockImplementation(async(name,args)=>name==='work_page_v2'?{data:page}:normal(name,args));
 const view=render(<WorkChat club="A" actor="one"/>);
 try{
  fireEvent.click(await screen.findByText('An A'));
  fireEvent.click(await screen.findByLabelText('chatReply.reply'));
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'New message'}});
  fireEvent.click(screen.getByLabelText('chatReply.cancel'));
  fireEvent.click(screen.getByLabelText('workChat.send'));
  await screen.findByRole('alert');
  expect(h.rpc.mock.calls.filter(([name])=>name==='work_send_v1')).toEqual([['work_send_v1',{p_club:'A',p_key:key,p_body:'New message',p_request:expect.any(String)}]]);
 }finally{view.unmount();Object.assign(FEATURES,{workChatReplies:false})}
});

it('filters authorized rooms by folded name and unread without searching private previews or fetching',async()=>{
 const rows=[
  {key,label:'Đỗ Hồng Anh',writable:true,last:'Shift',canAssign:false,unread:2},
  {key:'dm:b',label:'Minh Anh',writable:true,last:'Đỗ Hồng Anh',canAssign:false,unread:0},
  {key:'dept:service',label:'service',writable:true,last:null,canAssign:false,unread:1},
 ];
 h.rpc.mockResolvedValue({data:rows});
 const view=render(<WorkChat club="A" actor="one"/>);
 await screen.findByText('Minh Anh');
 const input=screen.getByRole('searchbox');
 const find=(value:string)=>fireEvent.change(input,{target:{value}});
 find('  DO hong ');
 expect(screen.queryByText('Minh Anh')).toBeNull();
 find('anh');
 fireEvent.click(screen.getByRole('button',{name:'workChat.onlyUnread'}));
 expect(screen.queryByText('Minh Anh')).toBeNull();
 expect(screen.getByText('Shift')).toBeTruthy();
 find('minh');
 expect(screen.getByText('workChat.noMatch')).toBeTruthy();
 fireEvent.click(screen.getByText('workChat.reset'));
 expect(input).toHaveValue('');
 expect(screen.getByText('Minh Anh')).toBeTruthy();
 find('service');
 expect(screen.getByText('clubTasks.service')).toBeTruthy();
 expect(h.rpc).toHaveBeenCalledTimes(1);
 view.rerender(<WorkChat club="B" actor="one"/>);
 await screen.findByText('Minh Anh');
 expect(screen.getByRole('searchbox')).toHaveValue('');
});
it('keeps the filtered row on Back, marks a draft without leaking its text and clears filters on access loss',async()=>{
 const normal=h.rpc.getMockImplementation()!;
 h.rpc.mockImplementation(async(name,args)=>name==='work_inbox_v1'?{data:[
  {key:'dm:b',label:'Binh',writable:true,last:null,canAssign:false,unread:0},
  {key,label:'An A',writable:true,last:null,canAssign:false,unread:1},
 ]}:normal(name,args));
 render(<><Navigation/><WorkChat club="A" actor="one"/></>);
 await screen.findByText('An A');
 fireEvent.change(screen.getByRole('searchbox'),{target:{value:'An A'}});
 fireEvent.click(screen.getByText('An A'));
 await screen.findByText('Only A');
 fireEvent.change(screen.getByRole('textbox'),{target:{value:'Private unsent'}});
 fireEvent.click(screen.getByText('System back'));
 expect(screen.getByRole('searchbox')).toHaveValue('An A');
 expect(screen.getByText('An A').closest('button')).toHaveFocus();
 expect(screen.getByText('workChat.draft')).toBeTruthy();
 expect(document.body.textContent).not.toContain('Private unsent');
 expect(screen.getByTestId('state').textContent).not.toContain('An A');
 h.rpc.mockResolvedValueOnce({error:{code:'42501'}});
 await act(async()=>h.signal({new:{club_id:'A'}}));
 fireEvent.click(await screen.findByText('clubTasks.retry'));
 await screen.findByText('Binh');
 expect(screen.getByRole('searchbox')).toHaveValue('');
 expect(screen.queryByText('workChat.draft')).toBeNull();
});

it.each([new TypeError('Failed to fetch'),new DOMException('Aborted','AbortError')])('hides on transport rejection and revalidates the draft after %s',async cause=>{
  await draftThread();
  h.rpc.mockRejectedValueOnce(cause);
  fireEvent(window,new Event('online'));
  const retry=await screen.findByText('clubTasks.retry');
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(retry);
  await screen.findByText('Only A');
  expect(screen.getByRole('textbox')).toHaveValue('handover');
});

const session={access_token:'fixture'};
function Portal({away=false,offline=false,link='first',auth=session,club='A',actor='one'}){
  const value=useWorkDraftScope(actor,auth,offline||!link?null:{staffId:link,status:'active',clubId:club,userId:actor},offline);
  return <WorkDraftScope.Provider value={value}>
    {!away&&!offline&&link&&<WorkChat club={club} actor={actor}/>}
  </WorkDraftScope.Provider>;
}
async function portalDraft(){
  const view=render(<Portal/>);
  fireEvent.click(await screen.findByText('An A'));
  await screen.findByText('Only A');
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'handover'}});
  return view;
}
it.each([{offline:true},{away:true}])('retains a draft across %j only after a fresh writable inbox',async props=>{
  const view=await portalDraft();
  view.rerender(<Portal {...props}/>);
  expect(screen.queryByRole('textbox')).toBeNull();
  view.rerender(<Portal/>);
  expect(screen.queryByText('workChat.draft')).toBeNull();
  fireEvent.click(await screen.findByText('An A'));
  expect(await screen.findByRole('textbox')).toHaveValue('handover');
});
it.each([{link:''},{link:'replacement'},{actor:'two'},{club:'B'},{auth:{...session}}])('forgets text after a scope change %j',async props=>{
  const view=await portalDraft();
  view.rerender(<Portal away {...props}/>);
  view.rerender(<Portal/>);
  fireEvent.click(await screen.findByText('An A'));
  expect(await screen.findByRole('textbox')).toHaveValue('');
});
it('settles a late send in the reopened portal without duplicating it',async()=>{
  const view=await portalDraft();
  let resolve!:(result:unknown)=>void;
  h.rpc.mockImplementationOnce(()=>new Promise(done=>{resolve=done}));
  fireEvent.click(screen.getByLabelText('workChat.send'));
  view.rerender(<Portal offline/>);
  view.rerender(<Portal/>);
  fireEvent.click(await screen.findByText('An A'));
  await screen.findByText('Only A');
  expect(screen.getByRole('textbox')).toHaveValue('handover');
  await act(async()=>resolve({data:2}));
  expect(screen.getByRole('textbox')).toHaveValue('');
  expect(h.rpc.mock.calls.filter(([name])=>name==='work_send_v1')).toHaveLength(1);
});

it('clears a reopened room on late access denial and keeps it empty on regrant',async()=>{
  const view=await portalDraft();
  let resolve!:(result:unknown)=>void;
  h.rpc.mockImplementationOnce(()=>new Promise(done=>{resolve=done}));
  fireEvent.click(screen.getByLabelText('workChat.send'));
  view.rerender(<Portal offline/>);
  view.rerender(<Portal/>);
  fireEvent.click(await screen.findByText('An A'));
  await screen.findByText('Only A');
  await act(async()=>resolve({error:{code:'42501'}}));
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByText('Only A')).toBeNull();
  fireEvent.click(screen.getByText('clubTasks.retry'));
  fireEvent.click(await screen.findByText('An A'));
  expect(await screen.findByRole('textbox')).toHaveValue('');
});

describe('server unread boundary',()=>{
 function history(n:number,first:number|null){
  const data=Array.from({length:n},(_,i)=>({...page[0],seq:11+i*3,body:'Post '+i,first_unread:first}));
  const normal=h.rpc.getMockImplementation()!;
  h.rpc.mockImplementation(async(name,args)=>name==='work_page_v1'
    ?{data:data.filter(m=>args.p_before==null||m.seq<args.p_before).slice(-60)}
    :normal(name,args));
  return data;
 }
 async function open(){
  render(<WorkChat club="A" actor="one"/>);
  fireEvent.click(await screen.findByText('An A'));
 }
 it('opens the first unread across pages, ignoring a stale inbox count and sequence gaps',async()=>{
  const data=history(125,17);
  await open();
  const line=await screen.findByText('workChat.unreadStart');
  expect(line.closest('[data-find-id]')).toHaveAttribute('data-find-id','17');
  expect(h.rpc.mock.calls.filter(([n])=>n==='work_page_v1').map(([,a])=>a.p_before)).toEqual([null,206,26]);
  data.forEach(m=>m.first_unread=null);
  await act(async()=>h.signal({new:{club_id:'A'}}));
  expect(screen.getByText('workChat.unreadStart')).toBe(line);
 });
 it('limits automatic backfill and offers explicit continuation before acknowledging a large backlog',async()=>{
  history(182,11);
  await open();
  const earlier=await screen.findByText('workChat.earlierUnread');
  expect(h.rpc.mock.calls.filter(([n])=>n==='work_page_v1')).toHaveLength(3);
  expect(h.rpc.mock.calls.some(([n])=>n==='work_seen_v1')).toBe(false);
  fireEvent.click(earlier);
  expect((await screen.findByText('workChat.unreadStart')).closest('[data-find-id]')).toHaveAttribute('data-find-id','11');
  expect(screen.queryByText('workChat.earlierUnread')).toBeNull();
 });
 it('advances through visible incoming timestamps, ignoring exits, own posts and unobserved rows',async()=>{
  const data=history(8,11);
  data[2].mine=true;
  let fire!:(events:Partial<IntersectionObserverEntry>[])=>void;
  const targets:Element[]=[];
  vi.stubGlobal('IntersectionObserver',class {
   constructor(cb:typeof fire,options:IntersectionObserverInit){expect(options.threshold).toBe(0.5);fire=cb}
   observe(el:Element){targets.push(el)}
   disconnect(){}
  });
  try{
   await open();await screen.findByText('workChat.unreadStart');
   expect(targets.map(el=>el.closest('[data-find-id]')?.getAttribute('data-find-id'))).toEqual(['11','14','20','23','26','29','32']);
   act(()=>fire([{target:targets[0],isIntersecting:true,intersectionRatio:1},{target:targets[1],isIntersecting:true,intersectionRatio:0.5},
    {target:targets[2],isIntersecting:true,intersectionRatio:1},{target:targets[2],isIntersecting:false,intersectionRatio:0},
    {target:targets[3],isIntersecting:true,intersectionRatio:0.49},{target:targets[4],isIntersecting:true,intersectionRatio:0}]));
   await waitFor(()=>expect(h.rpc.mock.calls.filter(([n])=>n==='work_seen_v1')).toEqual([
    ['work_seen_v1',{p_club:'A',p_key:key,p_seq:14}]
   ]));
  }finally{vi.unstubAllGlobals()}
 });
 it('does not invent unread rows when a second device caught up',async()=>{
  history(70,null);await open();await screen.findByText('Post 69');
  expect(screen.queryByText('workChat.unreadStart')).toBeNull();
  expect(h.rpc.mock.calls.filter(([n])=>n==='work_page_v1')).toHaveLength(1);
 });
 it('clears an interrupted unread backfill on permission loss',async()=>{
  history(70,11);
  const normal=h.rpc.getMockImplementation()!;
  h.rpc.mockImplementation(async(name,args)=>args.p_before?{error:{code:'42501'}}:normal(name,args));
  await open();await screen.findByText('clubTasks.retry');
  expect(screen.queryByText('Post 69')).toBeNull();
  expect(screen.queryByText('workChat.unreadStart')).toBeNull();
 });
});

describe('work read acknowledgements',()=>{
 async function visibleThread(){
  let fire!:()=>void;
  vi.stubGlobal('IntersectionObserver',class {
   constructor(cb:(entries:{isIntersecting:boolean;intersectionRatio:number}[])=>void){fire=()=>cb([{isIntersecting:true,intersectionRatio:1}]);}
   observe(){}
   disconnect(){}
  });
  await draftThread();
  return async()=>{await act(async()=>fire());};
 }
 it.each([null,0,0.5,'1',Number.MAX_SAFE_INTEGER+1])('requires a fresh visible row after an unverified result %j',async data=>{
  try{
   const show=await visibleThread();
   h.rpc.mockResolvedValueOnce({data});
   await show();
   expect(h.rpc.mock.calls.filter(([n])=>n==='work_seen_v1')).toHaveLength(1);
   await act(async()=>h.signal({new:{club_id:'A'}}));
   expect(h.rpc.mock.calls.filter(([n])=>n==='work_seen_v1')).toHaveLength(1);
   h.rpc.mockResolvedValueOnce({data:1});
   await show();
   await show();
   expect(h.rpc.mock.calls.filter(([n])=>n==='work_seen_v1')).toEqual(
    Array(2).fill(['work_seen_v1',{p_club:'A',p_key:key,p_seq:1}]));
  }finally{vi.unstubAllGlobals()}
 });
 it('respects a later confirmed cursor from a second device when the next page arrives',async()=>{
  try{
   const show=await visibleThread();
   h.rpc.mockResolvedValueOnce({data:7});
   await show();
   const normal=h.rpc.getMockImplementation()!;
   h.rpc.mockImplementation((n,args)=>n==='work_page_v1'?{data:[...page,{...page[0],seq:7,body:'Already read'}]}:normal(n,args));
   await act(async()=>h.signal({new:{club_id:'A'}}));
   await screen.findByText('Already read');
   await show();
   expect(h.rpc.mock.calls.filter(([n])=>n==='work_seen_v1')).toHaveLength(1);
  }finally{vi.unstubAllGlobals()}
 });
 it('does not let an older failed read erase a newer confirmation or retry an in-flight row',async()=>{
  try{
   const show=await visibleThread();
   let finish!:(value:unknown)=>void;
   h.rpc.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
   await show();
   await show();
   const normal=h.rpc.getMockImplementation()!;
   h.rpc.mockImplementation((n,args)=>n==='work_page_v1'?{data:[...page,{...page[0],seq:5,body:'New arrival'}]}:normal(n,args));
   await act(async()=>h.signal({new:{club_id:'A'}}));
   await screen.findByText('New arrival');
   h.rpc.mockResolvedValueOnce({data:5});
   await show();
   await act(async()=>finish({error:{},status:503}));
   await show();
   expect(h.rpc.mock.calls.filter(([n])=>n==='work_seen_v1').map(([,args])=>args.p_seq)).toEqual([1,5]);
  }finally{vi.unstubAllGlobals()}
 });
});
it.each([true,false])('revalidates the other room after a previous portal send is denied (retained %s)',async retained=>{
  const view=await portalDraft();
  let finish!:(value:unknown)=>void;
  h.rpc.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
  fireEvent.click(screen.getByLabelText('workChat.send'));
  view.rerender(<Portal away/>);
  const other={...inboxA.data[0],key:'dm:other',label:'Other'};
  h.rpc.mockResolvedValueOnce({data:[...inboxA.data,other]});
  view.rerender(<Portal/>);
  fireEvent.click(await screen.findByText('Other'));
  await screen.findByText('Only A');
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'other draft'}});
  let verify!:(value:unknown)=>void;
  h.rpc.mockImplementationOnce(()=>new Promise(resolve=>{verify=resolve}));
  await act(async()=>finish({error:{code:'42501'}}));
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByText('Only A')).toBeNull();
  expect(h.rpc.mock.calls.filter(([n])=>n==='work_inbox_v1')).toHaveLength(3);
  await act(async()=>verify({data:retained?[other]:[]}));
  if(retained){
    expect(await screen.findByRole('textbox')).toHaveValue('other draft');
    expect(screen.getByText('Other')).toBeVisible();
  }else{
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByText('Other')).toBeNull();
  }
  expect(h.rpc.mock.calls.filter(([n])=>n==='work_send_v1')).toHaveLength(1);
});

it('distinguishes retries for simultaneous chat and board failures',async()=>{
 h.rpc.mockResolvedValue({error:{code:'42501'},status:403});
 render(<TaskWorkspace club="A" renderChat={()=> <WorkChat club="A" actor="one"/>}/>);
 const chat=await screen.findByRole('button',{name:'workChat.title · clubTasks.retry'});
 const board=screen.getByRole('button',{name:'clubTasks.title · clubTasks.retry'});
 h.rpc.mockClear();
 fireEvent.click(chat);
 await waitFor(()=>expect(h.rpc).toHaveBeenCalledWith('work_inbox_v1',{p_club:'A'}));
 expect(h.rpc.mock.calls.some(([name])=>name==='club_task_board_v1')).toBe(false);
 h.rpc.mockClear();
 fireEvent.click(board);
 await waitFor(()=>expect(h.rpc).toHaveBeenCalledWith('club_task_board_v1',{p_club:'A'}));
 expect(h.rpc.mock.calls.some(([name])=>name==='work_inbox_v1')).toBe(false);
});
