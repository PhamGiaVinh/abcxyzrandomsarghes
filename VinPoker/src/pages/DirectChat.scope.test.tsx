import viLocale from '@/i18n/locales/vi.json';
import { FEATURES } from "@/lib/featureFlags";
import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const h=vi.hoisted(()=>({actor:'actor-a',session:{access_token:'session-a'},status:null as null|((status:string)=>void),realtime:null as null|((event:{new:unknown})=>void),users:{'actor-a':{id:'actor-a'},'new-scope':{id:'new-scope'}} as Record<string,{id:string}>,recipient:'person-a',rpc:vi.fn(),read:vi.fn(),write:vi.fn(),upload:vi.fn(),error:vi.fn(),nav:vi.fn()}));
vi.mock('react-router-dom',async()=>{const actual=await vi.importActual<typeof import('react-router-dom')>('react-router-dom');return {...actual,useParams:()=>({userId:h.recipient}),useNavigate:()=>h.nav};});
const translate=(key:string)=>key.startsWith('dmRecovery.') ? viLocale.dmRecovery[key.split('.')[1] as keyof typeof viLocale.dmRecovery] : key;
vi.mock('react-i18next',()=>({useTranslation:()=>({t:translate,i18n:{language:'vi'}})}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:h.users[h.actor],session:h.session,loading:false})}));
vi.mock('sonner',()=>({toast:{error:h.error}}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{
 rpc:h.rpc,
 storage:{from:()=>({upload:h.upload,getPublicUrl:(path:string)=>({data:{publicUrl:`https://test.invalid/${path}`}})})},
 from:(table:string)=>{let action='read',values:unknown;const filters:Record<string,string>={};const q={
  select:()=>q,gt:(_:string,stamp:string)=>{filters.after=stamp;return q;},gte:(_:string,stamp:string)=>{filters.since=stamp;return q;},eq:(key:string,value:string)=>{filters[key]=value;return q;},order:(key:string,o:{ascending:boolean})=>{filters.order=(filters.order||"")+key+":"+o.ascending+";";return q;},or:(v:string)=>{filters.or=v;return q;},limit:(n:number)=>{filters.limit=String(n);return q;},abortSignal:(signal:AbortSignal)=>{initialSignals.push(signal);return q;},
  insert:(value:unknown)=>{action='insert';values=value;return q;},update:(v:unknown)=>{values=v;action='update';return q;},
  maybeSingle:()=>h.read(table,filters),single:()=>h.write(table,action,filters,values),
  then:(resolve:(value:unknown)=>unknown,reject:(error:unknown)=>unknown)=>Promise.resolve(action==='read'?h.read(table,filters):h.write(table,action,filters,values)).then(resolve,reject),
 };return q;},channel:()=>{const c={on:(_event:unknown,_filter:unknown,callback:(event:{new:unknown})=>void)=>{h.realtime=callback;return c;},subscribe:(callback:(status:string)=>void)=>{h.status=callback;return c;}};return c;},removeChannel:vi.fn(),
}}));
import DirectChat from './DirectChat';
const initialSignals:AbortSignal[]=[];
function deferred(){let resolve!:(value:unknown)=>void;const promise=new Promise(r=>{resolve=r;});return{promise,resolve};}
describe('DirectChat scope and read failures',()=>{
 afterEach(()=>vi.useRealTimers());
 beforeEach(()=>{
  sessionStorage.clear();
  initialSignals.length=0;
  Object.defineProperty(HTMLElement.prototype,'scrollTo',{configurable:true,value:vi.fn()});
  h.actor='actor-a';h.session={access_token:'session-a'};h.realtime=null;h.status=null;h.recipient='person-a';h.read.mockReset().mockImplementation((table,filters)=>({data:table==='profiles'?{display_name:filters.user_id}:table==='direct_chats'?{id:'chat-a'}:[{chat_id:'chat-a',id:'message-a',sender_id:'person-a',kind:'text',content:'PRIVATE OLD MESSAGE',created_at:'2026-10-18T00:00:00Z'}],error:null}));
  h.write.mockReset().mockResolvedValue({data:null,error:null});h.error.mockReset();h.nav.mockReset();
  h.upload.mockReset().mockResolvedValue({data:null,error:null});
 });

 it('keeps history and prevents text and image sends when the current user has blocked the thread',async()=>{
  const previous=FEATURES.directBlock;
  Object.assign(FEATURES,{directBlock:true});
  try {
   h.rpc.mockResolvedValue({data:{blocked:true,revision:1},error:null});
   const mounted=render(<MemoryRouter><DirectChat/></MemoryRouter>);
   await screen.findByText('PRIVATE OLD MESSAGE');
   await screen.findByText('directBlock.unblock');
   expect(screen.getByRole('textbox')).toBeDisabled();
   fireEvent.change(mounted.container.querySelector('input[type=file]')!,{target:{files:[new File(['TEST'],'local.png',{type:'image/png'})]}});
   expect(h.upload).not.toHaveBeenCalled();
   expect(h.write).not.toHaveBeenCalled();
  } finally { Object.assign(FEATURES,{directBlock:previous}); }
 });
  it('keeps the draft while choosing IME candidates or holding Enter', async () => {
    render(<MemoryRouter><DirectChat/></MemoryRouter>);
    await screen.findByText('PRIVATE OLD MESSAGE');
    const field=screen.getByRole('textbox');
    fireEvent.change(field,{target:{value:'予約'}});
    for (const key of [{isComposing:true}, {keyCode:229}, {repeat:true}]) {
      fireEvent.keyDown(field,{key:'Enter',...key});
      expect(field).toBeEnabled();
      expect(field).toHaveValue('予約');
    }
    expect(h.write.mock.calls.filter(([,op])=>op==='insert')).toHaveLength(0);
  });

 it('keeps the draft and clears only a definitively refused new send',async()=>{
  h.write.mockResolvedValue({data:null,error:{code:'42501',message:'direct_unavailable'}});
  render(<MemoryRouter><DirectChat/></MemoryRouter>);
  await screen.findByText('PRIVATE OLD MESSAGE');
  const field=screen.getByRole('textbox');
  fireEvent.change(field,{target:{value:'draft'}});
  fireEvent.keyDown(field,{key:'Enter'});
  await waitFor(()=>expect(h.error).toHaveBeenCalledWith('directBlock.unavailable'));
  expect(field).toHaveValue('draft');
  expect(field).toBeEnabled();
  expect(screen.queryByText('dmRecovery.check')).toBeNull();
 });
 const row=(n:number)=>({id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),chat_id:'chat-a',sender_id:'person-a',kind:'text',content:'Resume '+n,created_at:'2026-10-18T00:00:00.123456Z'});
 it('fills a realtime outage over HTTP, preserves the draft and stops polling after a successful rejoin', async () => {
  const normal=h.read.getMockImplementation()!;
  let reads=0;
  h.read.mockImplementation((table,filters)=>table!=='direct_messages'?normal(table,filters)
    :!filters.since?{data:[row(1)]}:{data:[row(++reads+1),row(1)]});
  render(<MemoryRouter><DirectChat/></MemoryRouter>);
  await screen.findByText('Resume 1');
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'unsent draft'}});
  vi.useFakeTimers();
  act(()=>{h.status!('CHANNEL_ERROR');h.status!('CLOSED');});
  await act(async()=>vi.advanceTimersByTimeAsync(30000));
  expect(screen.getByText('Resume 2')).toBeVisible();
  expect(screen.getByText('dmResume.disconnected')).toBeVisible();
  expect(screen.getByRole('textbox')).toHaveValue('unsent draft');
  expect(reads).toBe(1);
  await act(async()=>vi.advanceTimersByTimeAsync(30000));
  expect(screen.getByText('Resume 3')).toBeVisible();
  await act(async()=>h.status!('SUBSCRIBED'));
  expect(screen.getByText('Resume 4')).toBeVisible();
  await act(async()=>vi.advanceTimersByTimeAsync(90000));
  expect(reads).toBe(3);
  expect(h.write).not.toHaveBeenCalled();
 });

 it('retries a transient gap with backoff and deduplicates events received before the retry',async()=>{
  const normal=h.read.getMockImplementation()!;
  let reads=0;
  h.read.mockImplementation((table,filters)=>table!=='direct_messages'?normal(table,filters)
    :!filters.since?{data:[row(1)]}:++reads<3?{error:{message:'gateway'},status:503}:{data:[row(3),row(2),row(1)]});
  render(<MemoryRouter><DirectChat/></MemoryRouter>);
  await screen.findByText('Resume 1');
  vi.useFakeTimers();
  await act(async()=>h.status!('SUBSCRIBED'));
  act(()=>h.realtime!({new:row(3)}));
  await act(async()=>vi.advanceTimersByTimeAsync(15000));
  expect(reads).toBe(2);
  await act(async()=>vi.advanceTimersByTimeAsync(29999));
  expect(reads).toBe(2);
  await act(async()=>vi.advanceTimersByTimeAsync(1));
  expect(screen.getAllByText(/^Resume /).map(node=>node.textContent)).toEqual(['Resume 1','Resume 2','Resume 3']);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(h.write).not.toHaveBeenCalled();
 });

 it('suspends gap reads while hidden or offline, and cancels the timer on exit', async()=>{
  const normal=h.read.getMockImplementation()!;
  const visible=vi.spyOn(document,'visibilityState','get');
  const online=vi.spyOn(navigator,'onLine','get');
  let reads=0;
  h.read.mockImplementation((table,filters)=>table!=='direct_messages'?normal(table,filters)
    :!filters.since?{data:[row(1)]}:{data:[row(++reads+1)]});
  const view=render(<MemoryRouter><DirectChat/></MemoryRouter>);
  await screen.findByText('Resume 1');
  vi.useFakeTimers();
  try {
    act(()=>h.status!('TIMED_OUT'));
    visible.mockReturnValue('hidden');
    await act(async()=>vi.advanceTimersByTimeAsync(60000));
    expect(reads).toBe(0);
    online.mockReturnValue(false);
    visible.mockReturnValue('visible');
    await act(async()=>{document.dispatchEvent(new Event('visibilitychange'));await vi.advanceTimersByTimeAsync(60000);});
    expect(reads).toBe(0);
    online.mockReturnValue(true);
    await act(async()=>{window.dispatchEvent(new Event('online'));});
    expect(reads).toBe(1);
    view.unmount();
    await act(async()=>vi.advanceTimersByTimeAsync(90000));
    expect(reads).toBe(1);
  } finally {visible.mockRestore();online.mockRestore();}
 });

 it.each([403,404])('does not loop on a rejected history response %i',async status=>{
  const normal=h.read.getMockImplementation()!;
  let reads=0;
  h.read.mockImplementation((table,filters)=>{
    if(table!=='direct_messages')return normal(table,filters);
    if(!filters.since)return {data:[row(1)]};
    reads++;
    return {error:{message:'denied'},status};
  });
  render(<MemoryRouter><DirectChat/></MemoryRouter>);
  await screen.findByText('Resume 1');
  vi.useFakeTimers();
  await act(async()=>h.status!('SUBSCRIBED'));
  await act(async()=>vi.advanceTimersByTimeAsync(120000));
  expect(reads).toBe(1);
  expect(screen.getByRole('alert')).toBeVisible();
 });

 it('holds the read marker after disconnection until the channel rejoins and history catches up',async()=>{
  const normal=h.read.getMockImplementation()!;
  h.read.mockImplementation((table,filters)=>table!=='direct_messages'?normal(table,filters):{data:[row(1)]});
  let notify!: (entries:{isIntersecting:boolean;intersectionRatio:number}[])=>void;
  vi.stubGlobal('IntersectionObserver',class {
    constructor(callback:typeof notify){notify=callback}
    observe(){}
    disconnect(){}
  });
  try {
    render(<MemoryRouter><DirectChat/></MemoryRouter>);
    await screen.findByText('Resume 1');
    act(()=>h.status!('CHANNEL_ERROR'));
    await act(async()=>notify([{isIntersecting:true,intersectionRatio:1}]));
    expect(h.write).not.toHaveBeenCalled();
    await act(async()=>h.status!('SUBSCRIBED'));
    await act(async()=>notify([{isIntersecting:true,intersectionRatio:1}]));
    expect(h.write).toHaveBeenCalledTimes(1);
  } finally {vi.unstubAllGlobals();}
 });
 it('recovers two missed pages after subscribe and merges a simultaneous echo in server order',async()=>{
  const normal=h.read.getMockImplementation()!,pending=deferred();
  h.read.mockImplementation((table,filters)=>table!=='direct_messages'?normal(table,filters)
   :!filters.since?{data:[row(1)]}:filters.or?{data:[row(2),row(1)]}:pending.promise);
  render(<MemoryRouter><DirectChat/></MemoryRouter>);
  await screen.findByText('Resume 1');
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'my draft'}});
  await act(async()=>{h.status!('SUBSCRIBED');h.realtime!({new:row(62)});});
  await act(async()=>pending.resolve({data:Array.from({length:61},(_,i)=>row(62-i))}));
  await screen.findByText('Resume 2');
  expect(screen.getAllByText(/^Resume /).map(node=>node.textContent)).toEqual(Array.from({length:62},(_,i)=>'Resume '+(i+1)));
  const requests=h.read.mock.calls.filter(([table,filters])=>table==='direct_messages'&&filters.since);
  expect(requests).toHaveLength(2);
  expect(requests[1][1].or).toContain('id.lt.'+row(3).id);
  expect(screen.getByRole('textbox')).toHaveValue('my draft');
 });
 it('rejects a wrong-thread event and keeps visible history while a failed resume is retried',async()=>{
  const normal=h.read.getMockImplementation()!;let failed=true;
  h.read.mockImplementation((table,filters)=>table!=='direct_messages'?normal(table,filters)
    :!filters.since?{data:[row(1)]}:failed?{error:{message:'offline'}}:{data:[row(2),row(1)]});
  render(<MemoryRouter><DirectChat/></MemoryRouter>);
  await screen.findByText('Resume 1');
  await act(async()=>{h.realtime!({new:{...row(5),chat_id:'different'}});window.dispatchEvent(new Event('online'));});
  expect(screen.queryByText('Resume 5')).toBeNull();
  const retry=await screen.findByRole('button',{name:'dmResume.retry'});
  expect(screen.getByText('Resume 1')).toBeVisible();
  failed=false;fireEvent.click(retry);
  await screen.findByText('Resume 2');
  expect(screen.queryByText('dmResume.failed')).toBeNull();
 });
 it('keeps the interruption visible after a successful manual fetch until realtime actually returns',async()=>{
  const normal=h.read.getMockImplementation()!;
  h.read.mockImplementation((table,filters)=>table!=='direct_messages'?normal(table,filters):{data:filters.since?[row(2),row(1)]:[row(1)]});
  render(<MemoryRouter><DirectChat/></MemoryRouter>);
  await screen.findByText('Resume 1');
  act(()=>h.status!('CHANNEL_ERROR'));
  fireEvent.click(await screen.findByRole('button',{name:'dmResume.retry'}));
  await screen.findByText('Resume 2');
  expect(screen.getByText('dmResume.disconnected')).toBeVisible();
  await act(async()=>h.status!('SUBSCRIBED'));
  expect(screen.queryByText('dmResume.disconnected')).toBeNull();
  expect(screen.getAllByText('Resume 2')).toHaveLength(1);
 });
 it('keeps the history cursor when an older DM is replayed',async()=>{
  const normal=h.read.getMockImplementation()!;
  const page=Array.from({length:61},(_,i)=>row(121-i));
  h.read.mockImplementation((table,f)=>table!=='direct_messages'?normal(table,f):{data:f.or?[row(61)]:page});
  render(<MemoryRouter><DirectChat/></MemoryRouter>);
  await screen.findByText('Resume 62');
  act(()=>h.realtime!({new:row(1)}));
  fireEvent.click(screen.getByText('directChat.older'));
  await screen.findByText('Resume 61');
  expect(h.read.mock.calls.find(([table,f])=>table==='direct_messages'&&f.or)?.[1].or).toContain(row(62).id);
  expect(screen.queryByText('Resume 1')).toBeNull();
 });
 it.each(['live','reconnect'])('keeps the reader anchored for a delayed DM on %s',async mode=>{
  const normal=h.read.getMockImplementation()!;
  h.read.mockImplementation((table,f)=>table!=='direct_messages'?normal(table,f):{data:f.since?[row(3),row(2),row(1)]:[row(3),row(1)]});
  render(<MemoryRouter><DirectChat/></MemoryRouter>);
  const target=(await screen.findByText('Resume 3')).closest<HTMLElement>('[data-find-id]')!;
  const area=target.closest<HTMLElement>('[data-thread-history]')!;
  Object.defineProperties(area,{clientHeight:{value:420},scrollHeight:{value:1800}});
  area.scrollTop=500;fireEvent.scroll(area);
  target.getBoundingClientRect=()=>({top:510+(screen.queryByText('Resume 2')?64:0)-area.scrollTop,bottom:80} as DOMRect);
  const y=target.getBoundingClientRect().top;
  await act(async()=>{if(mode==='live')h.realtime!({new:row(2)});else h.status!('SUBSCRIBED')});
  await screen.findByText('Resume 2');
  expect(target.getBoundingClientRect().top).toBe(y);
  expect(screen.queryByText('directChat.newMessages')).toBeNull();
 });
 it('keeps a reader on the old page with a new message prompt on reconnect',async()=>{
  const normal=h.read.getMockImplementation()!;
  h.read.mockImplementation((table,filters)=>table!=='direct_messages'?normal(table,filters):{data:filters.since?[row(2),row(1)]:[row(1)]});
  render(<MemoryRouter><DirectChat/></MemoryRouter>);
  const area=(await screen.findByText('Resume 1')).closest<HTMLElement>('[data-thread-history]')!;
  Object.defineProperties(area,{clientHeight:{value:420},scrollHeight:{value:1800}});
  area.scrollTop=500;fireEvent.scroll(area);
  await act(async()=>h.status!('SUBSCRIBED'));
  await screen.findByText('Resume 2');
  expect(area.scrollTop).toBe(500);
  fireEvent.click(screen.getByRole('button',{name:'directChat.newMessages'}));
  expect(area.scrollTop).toBe(1800);
 });
 it('does not acknowledge a live insert while missing pages are still being recovered',async()=>{
  const normal=h.read.getMockImplementation()!,pending=deferred();
  h.read.mockImplementation((table,filters)=>table!=='direct_messages'?normal(table,filters):filters.since?pending.promise:{data:[row(1)]});
  let notify!: (entries:{isIntersecting:boolean;intersectionRatio:number}[])=>void;
  vi.stubGlobal('IntersectionObserver',class {
    constructor(callback:typeof notify){notify=callback}
    observe(){}
    disconnect(){}
  });
  try{
    render(<MemoryRouter><DirectChat/></MemoryRouter>);
    await screen.findByText('Resume 1');
    await act(async()=>{h.status!('SUBSCRIBED');h.realtime!({new:row(3)});notify([{isIntersecting:true,intersectionRatio:1}]);});
    expect(h.write).not.toHaveBeenCalled();
    await act(async()=>pending.resolve({data:[row(3),row(2),row(1)]}));
    await screen.findByText('Resume 2');
    await act(async()=>notify([{isIntersecting:true,intersectionRatio:1}]));
    expect(h.write).toHaveBeenCalledTimes(1);
  }finally{vi.unstubAllGlobals();}
 });
 it('ignores late recovery after a session change',async()=>{
  const normal=h.read.getMockImplementation()!,pending=deferred();
  h.read.mockImplementation((table,filters)=>table!=='direct_messages'?normal(table,filters):filters.since?pending.promise:{data:[row(1)]});
  const view=()=> <MemoryRouter><DirectChat/></MemoryRouter>;
  const mounted=render(view());await screen.findByText('Resume 1');
  await act(async()=>h.status!('SUBSCRIBED'));
  const signal=initialSignals.at(-1)!;
  h.session={access_token:'session-two'};mounted.rerender(view());
  expect(signal.aborted).toBe(true);
  await act(async()=>pending.resolve({data:[row(9)]}));
  expect(screen.queryByText('Resume 9')).toBeNull();
 });
 describe('entry at the personal read cursor',()=>{
  function scenario(total:number,seen:number|null){
   const rows=Array.from({length:total},(_,i)=>({...row(i+1),created_at:'2026-10-18T00:00:00.'+String(i+1).padStart(6,'0')+'Z'}));
   const normal=h.read.getMockImplementation()!;
   h.read.mockImplementation((table,f)=>{
    if(table==='direct_chats')return {data:{id:'chat-a',user_a_last_read_at:seen?rows[seen-1].created_at:null,user_b_last_read_at:rows.at(-1)!.created_at}};
    if(table!=='direct_messages')return normal(table,f);
    const before=f.or?.split('id.lt.')[1]?.split(')')[0];
    const list=rows.filter(m=>(!f.sender_id||m.sender_id===f.sender_id)&&(!f.after||m.created_at>f.after)&&(!before||m.id<before));
    if(f.order==='created_at:false;id:false;')list.reverse();
    return {data:list.slice(0,+f.limit)};
   });
   return rows;
  }
  const mountChat=()=>render(<MemoryRouter><DirectChat/></MemoryRouter>);
  it('opens 501 messages at the first incoming after the actor cursor, including sub-millisecond differences',async()=>{
   const rows=scenario(501,376);rows[376].sender_id='actor-a';
   mountChat();await screen.findByText('Resume 501');
   expect((await screen.findByText('workChat.unreadStart')).closest('[data-find-id]')).toHaveAttribute('data-find-id',rows[377].id);
   expect(h.read).toHaveBeenCalledWith('direct_messages',expect.objectContaining({chat_id:'chat-a',sender_id:'person-a',after:rows[375].created_at,limit:'1'}));
   expect(h.write).not.toHaveBeenCalled();
  });
  it('limits automatic history to three pages and continues on demand',async()=>{
   scenario(201,null);mountChat();
   const earlier=await screen.findByText('Resume 22');
   expect(earlier).toBeVisible();
   expect(screen.queryByText('Resume 21')).toBeNull();
   expect(h.write).not.toHaveBeenCalled();
   fireEvent.click(screen.getByText('workChat.earlierUnread'));
   expect((await screen.findByText('workChat.unreadStart')).closest('[data-find-id]')).toHaveAttribute('data-find-id',row(1).id);
  });
  it('does not open at the other participant’s cursor when signed in as user B',async()=>{
   h.actor='new-scope';h.recipient='actor-a';
   const rows=scenario(61,null);rows.forEach(r=>r.sender_id='actor-a');
   mountChat();await screen.findByText('Resume 61');
   expect(screen.queryByText('workChat.unreadStart')).toBeNull();
   expect(h.read.mock.calls.filter(([n])=>n==='direct_messages')).toHaveLength(1);
  });
  it('advances only through a loaded visible photo, then sends one receipt for the last visible text',async()=>{
   const rows=scenario(4,1);rows[1].kind='image';rows[1].content='https://test.invalid/photo.jpg';
   const watchers=new Map<Element,(events:Partial<IntersectionObserverEntry>[])=>void>();
   vi.stubGlobal('IntersectionObserver',class {
    constructor(private callback:(events:Partial<IntersectionObserverEntry>[])=>void){}
    observe(node:Element){watchers.set(node,this.callback)}
    disconnect(){}
   });
   try{
    mountChat();await screen.findByText('Resume 4');
    const image=document.querySelector('img[loading=lazy]')!;
    expect(image).toBeTruthy();expect(watchers.has(image)).toBe(false);
    fireEvent.load(image);await waitFor(()=>expect(watchers.has(image)).toBe(true));
    const show=(target:Element)=>({target,isIntersecting:true,intersectionRatio:0.8});
    const first=watchers.get(image)!;
    act(()=>first([show(image)]));
    await waitFor(()=>expect(watchers.get(image)).not.toBe(first));
    act(()=>watchers.get(image)!([show(image)]));
    await waitFor(()=>expect(h.write).toHaveBeenCalledTimes(1));
    const texts=Array.from(document.querySelectorAll('[data-chat-receipt]')).filter(el=>el.tagName!=='IMG');
    expect(texts).toHaveLength(2);
    const end=texts[1];
    act(()=>first(texts.map(show)));
    await waitFor(()=>expect(watchers.get(end)).not.toBe(first));
    act(()=>watchers.get(end)!([show(end)]));
    await waitFor(()=>expect(h.write).toHaveBeenCalledTimes(2));
    expect(h.write.mock.calls.map(c=>c[3].user_a_last_read_at)).toEqual([rows[1].created_at,rows[3].created_at]);
   }finally{vi.unstubAllGlobals()}
  });
  it('does not acknowledge a partial timestamp group as fully seen',async()=>{
   const rows=scenario(4,1);rows[2].created_at=rows[1].created_at;
   mountChat();await screen.findByText('Resume 4');
   expect(screen.getByText('Resume 2').closest('[data-find-id]')!.querySelector('[data-chat-receipt]')).toBeNull();
   expect(screen.getByText('Resume 3').closest('[data-find-id]')!.querySelector('[data-chat-receipt]')).toBeTruthy();
  });
 });
 it('follows a reply from message 501 to the first tied message using the chat history cursor',async()=>{
  const previous=FEATURES.chatReplies;
  Object.assign(FEATURES,{chatReplies:true});
  try{
  const normal=h.read.getMockImplementation()!;
  const history=Array.from({length:501},(_,n)=>({reply_to_id:n===500?'00000000-0000-4000-8000-000000000001':null,chat_id:'chat-a',id:'00000000-0000-4000-8000-'+String(n+1).padStart(12,'0'),sender_id:'person-a',kind:'text',content:n===82?'Đổi lịch trực':'Test '+(n+1),created_at:'2026-10-18T00:00:00Z'}));
  h.read.mockImplementation((table,filters)=>{
    if(table!=='direct_messages')return normal(table,filters);
    const rows=filters.order==='created_at:false;id:false;'?[...history].reverse():history;
    const cursor=filters.or?.split('id.lt.')[1]?.split(')')[0];
    return {data:rows.filter(m=>!cursor||m.id<cursor).slice(0,+filters.limit),error:null};
  });
  render(<MemoryRouter><DirectChat/></MemoryRouter>);
  await screen.findByText('Test 501');
  expect(screen.queryByText('Test 1')).toBeNull();
  expect(h.write).not.toHaveBeenCalled();

  Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:vi.fn()});

  fireEvent.click(screen.getByRole('button',{name:/chatReply.original/}));
  await waitFor(()=>expect(document.activeElement?.getAttribute('data-find-id')).toBe(history[0].id),{timeout:3500});
  expect(h.write).not.toHaveBeenCalled();
  }finally{Object.assign(FEATURES,{chatReplies:previous})}
 },6000);
 it('searches across tied pages until the first matching message, without sending the term or writing a receipt',async()=>{
  const normal=h.read.getMockImplementation()!;
  const history=Array.from({length:501},(_,n)=>({chat_id:'chat-a',id:'00000000-0000-4000-8000-'+String(n+1).padStart(12,'0'),sender_id:'person-a',kind:'text',content:n===82?'Đổi lịch trực':'Test '+(n+1),created_at:'2026-10-18T00:00:00Z'}));
  h.read.mockImplementation((table,filters)=>{
    if(table!=='direct_messages')return normal(table,filters);
    const rows=filters.order==='created_at:false;id:false;'?[...history].reverse():history;
    const cursor=filters.or?.split('id.lt.')[1]?.split(')')[0];
    return {data:rows.filter(m=>!cursor||m.id<cursor).slice(0,+filters.limit),error:null};
  });
  render(<MemoryRouter><DirectChat/></MemoryRouter>);
  await screen.findByText('Test 501');
  expect(screen.queryByText('Test 1')).toBeNull();
  expect(h.write).not.toHaveBeenCalled();

  Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:vi.fn()});
  fireEvent.click(screen.getByRole('button',{name:'threadFind.open'}));
  const input=screen.getByRole('searchbox');
  const reads=()=>h.read.mock.calls.filter(([name])=>name==='direct_messages');
  fireEvent.change(input,{target:{value:'doi lich truc'}});
  expect(reads()).toHaveLength(1);
  fireEvent.keyDown(input,{key:'Enter'});
  fireEvent.keyDown(input,{key:'Enter'});
  await waitFor(()=>expect(document.querySelector('[data-found]')).toHaveTextContent('Đổi lịch trực'),{timeout:4000});
  expect(reads()).toHaveLength(7);
  expect(reads().every(([,f])=>f.chat_id==='chat-a')).toBe(true);
  expect(JSON.stringify(reads())).not.toContain('doi lich truc');
  expect(h.write).not.toHaveBeenCalled();
 });

 it('restores a reply draft in the same conversation and keeps cancellation after leaving',async()=>{
  const id='21000000-0000-4000-8000-000000000035';
  const previous=FEATURES.chatReplies;
  Object.assign(FEATURES,{chatReplies:true});
  try {
    const normal=h.read.getMockImplementation()!; h.read.mockImplementation((table,filters)=>table==='direct_messages'?{data:[{id,chat_id:'chat-a',sender_id:'person-a',content:'Private question',kind:'text',created_at:new Date().toISOString()}]}:normal(table,filters));
    h.write.mockImplementation((table,op,filters,row)=>({data:{...row,created_at:new Date().toISOString(),deleted_at:null},error:null}));
    const first=render(<MemoryRouter><DirectChat/></MemoryRouter>);
    await screen.findByText('Private question');
    fireEvent.click(screen.getByRole('button',{name:'chatReply.reply'}));
    fireEvent.change(screen.getByRole('textbox'),{target:{value:'Unsent answer'}});
    first.unmount();
    const second=render(<MemoryRouter><DirectChat/></MemoryRouter>);
    expect(await screen.findByRole('textbox')).toHaveValue('Unsent answer');
    expect(screen.getByRole('button',{name:'chatReply.reply'})).toHaveAttribute('aria-pressed','true');
    fireEvent.click(screen.getByRole('button',{name:'chatReply.cancel'}));
    second.unmount();
    render(<MemoryRouter><DirectChat/></MemoryRouter>);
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
    const normal=h.read.getMockImplementation()!; h.read.mockImplementation((table,filters)=>table==='direct_messages'?{data:[{id,chat_id:'chat-a',sender_id:'person-a',content:'Private question',kind:'text',created_at:new Date().toISOString()}]}:normal(table,filters));
    h.write.mockImplementation((table,op,filters,row)=>({data:{...row,created_at:new Date().toISOString(),deleted_at:null},error:null}));
    render(<MemoryRouter><DirectChat/></MemoryRouter>);
    await screen.findByText('Private question');
    fireEvent.click(screen.getByRole('button',{name:'chatReply.reply'}));
    const input=screen.getByRole('textbox');
    expect(input).toHaveFocus();
    fireEvent.change(input,{target:{value:'My answer'}});
    fireEvent.keyDown(input,{key:'Enter'});
    await waitFor(()=>expect(input).toHaveValue(''));
    expect(screen.queryByText('chatReply.replying')).toBeNull();
    const rows=h.write.mock.calls.filter(([table,op])=>table==='direct_messages'&&op==='insert');
    expect(rows).toHaveLength(1);
    expect(rows[0][3]).toMatchObject({content:'My answer',reply_to_id:id});
    expect(JSON.stringify(rows)).not.toContain('Private question');
  }finally{Object.assign(FEATURES,{chatReplies:previous});}
 });
 it('shows 501 first, keeps tied timestamps stable and never marks a hidden page',async()=>{
  const normal=h.read.getMockImplementation()!;
  const history=Array.from({length:501},(_,n)=>({id:'00000000-0000-4000-8000-'+String(n+1).padStart(12,'0'),chat_id:'chat-a',sender_id:'person-a',kind:'text',content:'Test '+(n+1),created_at:'2026-10-18T00:00:00Z'}));
  h.read.mockImplementation((table,filters)=>{
    if(table!=='direct_messages')return normal(table,filters);
    const rows=filters.order==='created_at:false;id:false;'?[...history].reverse():history;
    const cursor=filters.or?.split('id.lt.')[1]?.split(')')[0];
    return {data:rows.filter(m=>!cursor||m.id<cursor).slice(0,+filters.limit),error:null};
  });
  render(<MemoryRouter><DirectChat/></MemoryRouter>);
  await screen.findByText('Test 501');
  expect(screen.queryByText('Test 1')).toBeNull();
  expect(h.write).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('directChat.older'));
  await screen.findByText('Test 401');
  expect(screen.getAllByText('Test 451')).toHaveLength(1);
 });

it.each(['retry','denied','invalid','offscreen','unmounted'] as const)('handles a failed visible read receipt on %s',async mode=>{
  let notify!: (entries:{isIntersecting:boolean;intersectionRatio:number}[])=>void;
  vi.stubGlobal('IntersectionObserver',class {
    constructor(cb:typeof notify){notify=cb;}
    observe(){}
    disconnect(){}
  });
  try {
    const page=render(<MemoryRouter><DirectChat/></MemoryRouter>);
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
  h.read.mockImplementation((table,filters)=>table!=='direct_messages'?normal(table,filters):{data:[
    {chat_id:'chat-a',id:'incoming-photo',sender_id:'person-a',created_at:time,kind:'image',content:'https://test.invalid/demo.jpg'},
  ]});
  const observe=vi.fn();
  let notify!:(rows:{isIntersecting:boolean;intersectionRatio:number}[])=>void;
  vi.stubGlobal('IntersectionObserver',class {
    constructor(cb:typeof notify){notify=cb}
    observe=observe; disconnect(){}
  });
  try {
    render(<MemoryRouter><DirectChat/></MemoryRouter>);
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

it('observes the incoming timestamp even when another device has already replied',async()=>{
  const normal=h.read.getMockImplementation()!;
  const time='2026-10-18T00:00:00Z';
  h.read.mockImplementation((table,filters)=>table!=='direct_messages'?normal(table,filters):{data:[
    {chat_id:'chat-a',id:'reply',kind:'text',sender_id:'actor-a',content:'My reply',created_at:'2026-10-18T00:01:00Z'},
    {chat_id:'chat-a',id:'incoming',kind:'text',sender_id:'person-a',content:'Peer question',created_at:time},
  ]});
  let notify!: (entries:{isIntersecting:boolean;intersectionRatio:number}[])=>void;
  let target:Element|undefined;
  vi.stubGlobal('IntersectionObserver',class {
    constructor(callback:typeof notify){notify=callback;}
    observe(node:Element){target=node;}
    disconnect(){}
  });
  try {
  render(<MemoryRouter><DirectChat/></MemoryRouter>);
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
  await waitFor(()=>expect(h.write).toHaveBeenCalledWith('direct_chats','update',
    {id:'chat-a',or:`user_a_last_read_at.is.null,user_a_last_read_at.lt.${time}`},{user_a_last_read_at:time}));
  expect(h.write).toHaveBeenCalledOnce();
  } finally { vi.unstubAllGlobals(); }
});
 it('does not advance read receipts for an outgoing-only page',async()=>{
  const normal=h.read.getMockImplementation()!;
  h.read.mockImplementation((table,filters)=>table!=='direct_messages'?normal(table,filters):{data:[
    {chat_id:'chat-a',id:'reply',kind:'text',sender_id:'actor-a',content:'Only reply',created_at:'2026-10-18T00:01:00Z'},
  ]});
  const observe=vi.fn();
  vi.stubGlobal('IntersectionObserver',class {observe=observe;disconnect(){}});
  try {
    render(<MemoryRouter><DirectChat/></MemoryRouter>);
    await screen.findByText('Only reply');
    expect(observe).not.toHaveBeenCalled();
    expect(h.write).not.toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); }
 });
 it('advances the right participant marker only on a visible end, using server time',async()=>{
  let notify!: (entries:{isIntersecting:boolean;intersectionRatio:number}[])=>void;
  vi.stubGlobal('IntersectionObserver',class {
    constructor(callback:typeof notify){notify=callback}
    observe(){}
    disconnect(){}
  });
  try{
    render(<MemoryRouter><DirectChat/></MemoryRouter>);
    await screen.findByText('PRIVATE OLD MESSAGE');
    await act(async()=>notify([{isIntersecting:false,intersectionRatio:0}]));
    expect(h.write).not.toHaveBeenCalled();
    await act(async()=>notify([{isIntersecting:true,intersectionRatio:1}]));
    expect(h.write).toHaveBeenCalledWith('direct_chats','update',
      {id:'chat-a',or:'user_a_last_read_at.is.null,user_a_last_read_at.lt.2026-10-18T00:00:00Z'},
      {user_a_last_read_at:'2026-10-18T00:00:00Z'});
  }finally{vi.unstubAllGlobals()}
 });
 it.each(['profiles','direct_chats','direct_messages'])('bounds hung initial %s and ignores late data after explicit retry',async(target)=>{
  vi.useFakeTimers();const pending=deferred(),normal=h.read.getMockImplementation()!;let hanging=true;
  h.read.mockImplementation((table,filters)=>table===target&&hanging?pending.promise:normal(table,filters));
  render(<MemoryRouter><DirectChat/></MemoryRouter>);await act(async()=>{});
  await act(async()=>{await vi.advanceTimersByTimeAsync(20001);});
  expect(screen.getByRole('alert')).toHaveTextContent('Không tải được cuộc trò chuyện');
  expect(initialSignals.length).toBeGreaterThan(0);
  expect(initialSignals.every(signal=>signal.aborted)).toBe(true);
  expect(h.write.mock.calls.some(([table,action])=>table==='direct_chats'&&action==='update')).toBe(false);
  hanging=false;await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Thử tải lại cuộc trò chuyện'})));
  expect(screen.getByText('PRIVATE OLD MESSAGE')).toBeInTheDocument();
  const markerCount=h.write.mock.calls.filter(([table,action])=>table==='direct_chats'&&action==='update').length;
  await act(async()=>pending.resolve({data:target==='profiles'?{display_name:'LATE OLD PROFILE'}:target==='direct_chats'?{id:'late-old-chat'}:[{id:'late-old',sender_id:'person-a',kind:'text',content:'LATE OLD MESSAGE',created_at:'2026-10-18T00:00:00Z'}],error:null}));
  expect(screen.queryByText('LATE OLD PROFILE')).not.toBeInTheDocument();
  expect(screen.queryByText('LATE OLD MESSAGE')).not.toBeInTheDocument();
  expect(h.write.mock.calls.filter(([table,action])=>table==='direct_chats'&&action==='update')).toHaveLength(markerCount);
 });
 it('resolves a timed-out get-or-create by reading the existing pair on retry, not blindly reinserting',async()=>{
  vi.useFakeTimers();const pending=deferred(),normal=h.read.getMockImplementation()!;let created=false;
  h.read.mockImplementation((table,filters)=>table==='direct_chats'?{data:created?{id:'chat-a'}:null,error:null}:normal(table,filters));
  h.write.mockImplementation((table,action)=>table==='direct_chats'&&action==='insert'?pending.promise:{data:null,error:null});
  render(<MemoryRouter><DirectChat/></MemoryRouter>);await act(async()=>{});
  expect(h.write.mock.calls.filter(([table,action])=>table==='direct_chats'&&action==='insert')).toHaveLength(1);
  await act(async()=>{await vi.advanceTimersByTimeAsync(20001);});
  expect(screen.getByRole('alert')).toHaveTextContent('Không tải được cuộc trò chuyện');
  expect(initialSignals.every(signal=>signal.aborted)).toBe(true);
  created=true;await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Thử tải lại cuộc trò chuyện'})));
  expect(screen.getByText('PRIVATE OLD MESSAGE')).toBeInTheDocument();
  await act(async()=>pending.resolve({data:{id:'chat-a'},error:null}));
  expect(h.write.mock.calls.filter(([table,action])=>table==='direct_chats'&&action==='insert')).toHaveLength(1);
  expect(h.write.mock.calls.filter(([table,action])=>table==='direct_chats'&&action==='update')).toHaveLength(0); // no visible intersection in jsdom
 });
 it('uses the authenticated owner folder and a unique object name for DM images',async()=>{
  const mounted=render(<MemoryRouter><DirectChat/></MemoryRouter>);await screen.findByText('PRIVATE OLD MESSAGE');
  fireEvent.change(mounted.container.querySelector('input[type=file]')!,{target:{files:[new File(['TEST'],'local.png',{type:'image/png'})]}});
  await waitFor(()=>expect(h.upload).toHaveBeenCalledTimes(1));
  expect(h.upload.mock.calls[0][0]).toMatch(/^actor-a\/dm\/chat-a\/[a-f0-9-]{36}\.png$/);
  await waitFor(()=>expect(h.write.mock.calls.filter(([table,action])=>table==='direct_messages'&&action==='insert')).toHaveLength(1));
  const payload=h.write.mock.calls.find(([table,action])=>table==='direct_messages'&&action==='insert')![3];
  expect(payload.content).toBe(`private-chat:v1:${h.upload.mock.calls[0][0]}`);
  expect(payload.content).not.toContain('http');
 });
  it('unlocks a stalled private upload without publishing its late result',async()=>{

    const mounted=render(<MemoryRouter><DirectChat/></MemoryRouter>);
    await screen.findByText('PRIVATE OLD MESSAGE');
    let finish!:(result:{error:null})=>void;
    h.upload.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));
    const input=mounted.container.querySelector('input[type=file]')!;
    const control=screen.getByTitle('directChat.sendImg');
    vi.useFakeTimers();
    try {
      fireEvent.change(input,{target:{files:[new File(['TEST'],'test.png',{type:'image/png'})]}});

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
 it('serializes same-tick image picks and blocks a simultaneous text send',async()=>{
  const pending=deferred();h.upload.mockReturnValue(pending.promise);
  const mounted=render(<MemoryRouter><DirectChat/></MemoryRouter>);await screen.findByText('PRIVATE OLD MESSAGE');
  const input=mounted.container.querySelector('input[type=file]')!;
  fireEvent.change(screen.getByPlaceholderText('directChat.typeMsg'),{target:{value:'TEST separate text'}});
  act(()=>{
   const image=new File(['TEST'],'local.png',{type:'image/png'});
   fireEvent.change(input,{target:{files:[image]}});fireEvent.change(input,{target:{files:[image]}});
   fireEvent.keyDown(screen.getByPlaceholderText('directChat.typeMsg'),{key:'Enter'});
  });
  expect(h.upload).toHaveBeenCalledTimes(1);
  expect(h.write.mock.calls.filter(([table,action])=>table==='direct_messages'&&action==='insert')).toHaveLength(0);
  await act(async()=>pending.resolve({data:null,error:null}));
  await waitFor(()=>expect(h.write.mock.calls.filter(([table,action])=>table==='direct_messages'&&action==='insert')).toHaveLength(1));
 });
 it('retains an image message identity after commit response loss and resolves it after remount without reupload',async()=>{
  let receipt:Record<string,unknown>|null=null;
  const normal=h.read.getMockImplementation()!;
  h.read.mockImplementation((table,filters)=>table==='direct_messages'&&filters.id?{data:receipt,error:null}:normal(table,filters));
  h.write.mockImplementation((table,action,_filters,body)=>{
   if(table==='direct_messages'&&action==='insert'){receipt={...body,created_at:'2026-10-21T00:00:00Z'};return{data:null,error:{message:'LOCAL image response lost'}};}
   return{data:null,error:null};
  });
  const first=render(<MemoryRouter><DirectChat/></MemoryRouter>);await screen.findByText('PRIVATE OLD MESSAGE');
  fireEvent.change(first.container.querySelector('input[type=file]')!,{target:{files:[new File(['TEST'],'local.png',{type:'image/png'})]}});
  await screen.findByRole('button',{name:'Kiểm tra tin nhắn đang chờ'});
  expect(receipt!.id).toMatch(/^[a-f0-9-]{36}$/i);expect(sessionStorage.length).toBe(1);
  first.unmount();render(<MemoryRouter><DirectChat/></MemoryRouter>);await screen.findByText('PRIVATE OLD MESSAGE');
  fireEvent.click(await screen.findByRole('button',{name:'Kiểm tra tin nhắn đang chờ'}));
  await waitFor(()=>expect(sessionStorage.length).toBe(0));
  expect(h.upload).toHaveBeenCalledTimes(1);
  expect(h.write.mock.calls.filter(([table,action])=>table==='direct_messages'&&action==='insert')).toHaveLength(1);
 });
 it('does not upload an image while a text send is in flight or unresolved',async()=>{
  const pending=deferred(),mounted=render(<MemoryRouter><DirectChat/></MemoryRouter>);await screen.findByText('PRIVATE OLD MESSAGE');
  h.write.mockImplementation((table,action)=>table==='direct_messages'&&action==='insert'?pending.promise:{data:null,error:null});
  fireEvent.change(screen.getByPlaceholderText('directChat.typeMsg'),{target:{value:'LOCAL pending text'}});
  const choose=()=>fireEvent.change(mounted.container.querySelector('input[type=file]')!,{target:{files:[new File(['TEST'],'local.png',{type:'image/png'})]}});
  act(()=>{fireEvent.keyDown(screen.getByPlaceholderText('directChat.typeMsg'),{key:'Enter'});choose();});
  expect(h.upload).not.toHaveBeenCalled();
  await act(async()=>pending.resolve({data:null,error:new Error('LOCAL response lost')}));
  choose();expect(h.upload).not.toHaveBeenCalled();
 });
 it('retries a missing image with the same message and object only after explicit receipt read',async()=>{
  let count=0;const normal=h.read.getMockImplementation()!;
  h.read.mockImplementation((table,filters)=>table==='direct_messages'&&filters.id?{data:null,error:null}:normal(table,filters));
  h.write.mockImplementation((table,action,_filters,body)=>{
   if(table==='direct_messages'&&action==='insert')return ++count===1?{data:null,error:{message:'LOCAL not delivered'}}:{data:{...body,created_at:'2026-10-21T00:00:00Z'},error:null};
   return{data:null,error:null};
  });
  const mounted=render(<MemoryRouter><DirectChat/></MemoryRouter>);await screen.findByText('PRIVATE OLD MESSAGE');
  fireEvent.change(mounted.container.querySelector('input[type=file]')!,{target:{files:[new File(['TEST'],'local.png',{type:'image/png'})]}});
  await screen.findByRole('button',{name:'Kiểm tra tin nhắn đang chờ'});
  expect(screen.queryByRole('button',{name:'Gửi lại ảnh đang chờ'})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Kiểm tra tin nhắn đang chờ'}));
  const retry=await screen.findByRole('button',{name:'Gửi lại ảnh đang chờ'});
  expect(screen.getByRole('alert')).toHaveTextContent('Chưa tìm thấy ảnh đang chờ');
  act(()=>{fireEvent.click(retry);fireEvent.click(retry);});
  await waitFor(()=>expect(sessionStorage.length).toBe(0));
  const writes=h.write.mock.calls.filter(([table,action])=>table==='direct_messages'&&action==='insert');
  expect(writes).toHaveLength(2);expect(writes[1][3]).toEqual(writes[0][3]);expect(h.upload).toHaveBeenCalledTimes(1);
 });
 it('bounds an uncertain image message insert and ignores its late acknowledgement',async()=>{
  vi.useFakeTimers();const pending=deferred();let sent:Record<string,unknown>={};
  h.write.mockImplementation((table,action,_filters,body)=>{
   if(table==='direct_messages'&&action==='insert'){sent={...body,created_at:'2026-10-21T00:00:00Z'};return pending.promise;}
   return{data:null,error:null};
  });
  const mounted=render(<MemoryRouter><DirectChat/></MemoryRouter>);await act(async()=>{});
  fireEvent.change(mounted.container.querySelector('input[type=file]')!,{target:{files:[new File(['TEST'],'local.png',{type:'image/png'})]}});
  // Flush the real WebCrypto digest before advancing the bounded response timer.
  await act(async()=>{await vi.waitFor(()=>expect(h.write.mock.calls.some(([table,action])=>table==='direct_messages'&&action==='insert')).toBe(true));});
  await act(async()=>{await vi.advanceTimersByTimeAsync(20001);});
  expect(screen.getByRole('alert')).toHaveTextContent('Chưa xác nhận được ảnh đã gửi');
  expect(sessionStorage.length).toBe(1);
  await act(async()=>pending.resolve({data:sent,error:null}));
  expect(sessionStorage.length).toBe(1);expect(screen.getByRole('button',{name:'directChat.sendImg'})).toBeDisabled();
 });
 it('does not insert an old-scope image message after account replacement',async()=>{
  const pending=deferred();h.upload.mockReturnValue(pending.promise);
  const mounted=render(<MemoryRouter><DirectChat/></MemoryRouter>);await screen.findByText('PRIVATE OLD MESSAGE');
  fireEvent.change(mounted.container.querySelector('input[type=file]')!,{target:{files:[new File(['TEST'],'local.png',{type:'image/png'})]}});
  await waitFor(()=>expect(h.upload).toHaveBeenCalledTimes(1));
  h.actor='new-scope';mounted.rerender(<MemoryRouter><DirectChat/></MemoryRouter>);
  await act(async()=>pending.resolve({data:null,error:null}));
  expect(h.write.mock.calls.filter(([table,action])=>table==='direct_messages'&&action==='insert')).toHaveLength(0);
 });
 it('serializes same-tick Enter sends and supplies one durable message ID',async()=>{
  const pending=deferred();render(<MemoryRouter><DirectChat/></MemoryRouter>);await screen.findByText('PRIVATE OLD MESSAGE');
  h.write.mockImplementation((table,action)=>table==='direct_messages'&&action==='insert'?pending.promise:{data:null,error:null});
  const input=screen.getByPlaceholderText('directChat.typeMsg');fireEvent.change(input,{target:{value:'LOCAL TEST SEND'}});
  act(()=>{fireEvent.keyDown(input,{key:'Enter'});fireEvent.keyDown(input,{key:'Enter'});});
  await waitFor(()=>expect(h.write.mock.calls.filter(([table,action])=>table==='direct_messages'&&action==='insert')).toHaveLength(1));
  const calls=h.write.mock.calls.filter(([table,action])=>table==='direct_messages'&&action==='insert');
  expect(calls[0][3].id).toMatch(/^[a-f0-9-]{36}$/i);
  await act(async()=>pending.resolve({data:null,error:new Error('LOCAL response lost')}));
 });
 it('keeps an unknown send pending rather than offering another new insert',async()=>{
  render(<MemoryRouter><DirectChat/></MemoryRouter>);await screen.findByText('PRIVATE OLD MESSAGE');
  h.write.mockImplementation((table,action)=>table==='direct_messages'&&action==='insert'?{data:null,error:new Error('LOCAL response lost')}:{data:null,error:null});
  const input=screen.getByPlaceholderText('directChat.typeMsg');fireEvent.change(input,{target:{value:'LOCAL TEST SEND'}});fireEvent.keyDown(input,{key:'Enter'});
  await screen.findByRole('button',{name:'Kiểm tra tin nhắn đang chờ'});
  fireEvent.keyDown(input,{key:'Enter'});
  expect(h.write.mock.calls.filter(([table,action])=>table==='direct_messages'&&action==='insert')).toHaveLength(1);
 });
 it('shows only the confirmed row and deduplicates a realtime echo',async()=>{
  let receipt:Record<string,unknown>={};
  h.write.mockImplementation((table,action,_filters,body)=>{
   if(table==='direct_messages'&&action==='insert'){receipt={...body,created_at:'2026-10-19T01:00:00Z'};return{data:receipt,error:null};}
   return{data:null,error:null};
  });
  render(<MemoryRouter><DirectChat/></MemoryRouter>);await screen.findByText('PRIVATE OLD MESSAGE');
  const input=screen.getByPlaceholderText('directChat.typeMsg');fireEvent.change(input,{target:{value:'LOCAL CONFIRMED SEND'}});fireEvent.keyDown(input,{key:'Enter'});
  await screen.findByText('LOCAL CONFIRMED SEND');await waitFor(()=>expect(input).toHaveValue(''));
  await act(async()=>h.realtime!({new:receipt}));
  expect(screen.getAllByText('LOCAL CONFIRMED SEND')).toHaveLength(1);expect(sessionStorage.length).toBe(0);
 });
 it('recovers a lost committed response after remount without another insert',async()=>{
  let receipt:Record<string,unknown>|null=null;
  h.write.mockImplementation((table,action,_filters,body)=>{
   if(table==='direct_messages'&&action==='insert'){receipt={...body,created_at:'2026-10-19T01:00:00Z'};return{data:null,error:new Error('LOCAL lost after commit')};}
   return{data:null,error:null};
  });
  const original=h.read.getMockImplementation()!;
  h.read.mockImplementation((table,filters)=>table==='direct_messages'&&filters.id?{data:receipt,error:null}:original(table,filters));
  const first=render(<MemoryRouter><DirectChat/></MemoryRouter>);await screen.findByText('PRIVATE OLD MESSAGE');
  const input=screen.getByPlaceholderText('directChat.typeMsg');fireEvent.change(input,{target:{value:'LOCAL RECOVERED SEND'}});fireEvent.keyDown(input,{key:'Enter'});
  await screen.findByRole('button',{name:'Kiểm tra tin nhắn đang chờ'});
  expect(Array.from({length:sessionStorage.length},(_,n)=>sessionStorage.getItem(sessionStorage.key(n)!)).join('')).not.toContain('LOCAL RECOVERED SEND');
  first.unmount();render(<MemoryRouter><DirectChat/></MemoryRouter>);await screen.findByText('PRIVATE OLD MESSAGE');
  fireEvent.click(await screen.findByRole('button',{name:'Kiểm tra tin nhắn đang chờ'}));
  await screen.findByText('LOCAL RECOVERED SEND', {selector:'div'});
  await waitFor(()=>expect(sessionStorage.length).toBe(0));
  expect(h.write.mock.calls.filter(([table,action])=>table==='direct_messages'&&action==='insert')).toHaveLength(1);
  expect(h.read).toHaveBeenCalledWith('direct_messages',{id:receipt!.id,chat_id:'chat-a',sender_id:'actor-a'});
 });
 it('reuses the original ID only after a missing receipt and exact content retry',async()=>{
  let writes=0;
  h.write.mockImplementation((table,action,_filters,body)=>{
   if(table==='direct_messages'&&action==='insert')return++writes===1?{data:null,error:new Error('LOCAL not delivered')}:{data:{...body,created_at:'2026-10-19T01:00:00Z'},error:null};
   return{data:null,error:null};
  });
  const original=h.read.getMockImplementation()!;
  h.read.mockImplementation((table,filters)=>table==='direct_messages'&&filters.id?{data:null,error:null}:original(table,filters));
  render(<MemoryRouter><DirectChat/></MemoryRouter>);await screen.findByText('PRIVATE OLD MESSAGE');
  const input=screen.getByPlaceholderText('directChat.typeMsg');fireEvent.change(input,{target:{value:'LOCAL SAME KEY SEND'}});fireEvent.keyDown(input,{key:'Enter'});
  fireEvent.click(await screen.findByRole('button',{name:'Kiểm tra tin nhắn đang chờ'}));
  await waitFor(()=>expect(input).toBeEnabled());
  fireEvent.change(input,{target:{value:'DIFFERENT PAYLOAD'}});fireEvent.keyDown(input,{key:'Enter'});
  await screen.findByText('Hãy nhập lại đúng nội dung tin nhắn đang chờ để gửi cùng mã.');expect(writes).toBe(1);
  fireEvent.change(input,{target:{value:'LOCAL SAME KEY SEND'}});fireEvent.keyDown(input,{key:'Enter'});
  await screen.findByText('LOCAL SAME KEY SEND', {selector:'div'});
  const inserts=h.write.mock.calls.filter(([table,action])=>table==='direct_messages'&&action==='insert');
  expect(inserts).toHaveLength(2);expect(inserts[1][3]).toEqual(inserts[0][3]);await waitFor(()=>expect(sessionStorage.length).toBe(0));
 });
 it.each([null,{id:'other',chat_id:'chat-a',sender_id:'actor-a',kind:'text',content:'LOCAL UNCONFIRMED',created_at:'2026-10-19T00:00:00Z'}])('does not clear the draft for an unconfirmed successful response',async(data)=>{
  h.write.mockImplementation((table,action)=>table==='direct_messages'&&action==='insert'?{data,error:null}:{data:null,error:null});
  render(<MemoryRouter><DirectChat/></MemoryRouter>);await screen.findByText('PRIVATE OLD MESSAGE');
  const input=screen.getByPlaceholderText('directChat.typeMsg');fireEvent.change(input,{target:{value:'LOCAL UNCONFIRMED'}});fireEvent.keyDown(input,{key:'Enter'});
  await screen.findByRole('button',{name:'Kiểm tra tin nhắn đang chờ'});expect(input).toHaveValue('LOCAL UNCONFIRMED');
  expect(screen.queryByText('LOCAL UNCONFIRMED', {selector:'div'})).toBeNull();expect(sessionStorage.length).toBe(1);
 });
 it('does not dispatch a message when the journal cannot be retained',async()=>{
  render(<MemoryRouter><DirectChat/></MemoryRouter>);await screen.findByText('PRIVATE OLD MESSAGE');
  const set=vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw new Error('LOCAL storage unavailable');});
  try{
   const input=screen.getByPlaceholderText('directChat.typeMsg');fireEvent.change(input,{target:{value:'LOCAL NOT SENT'}});fireEvent.keyDown(input,{key:'Enter'});
   await screen.findByText('Chưa gửi tin nhắn vì không chuẩn bị được mã thao tác. Hãy tải lại cuộc trò chuyện rồi thử lại.');
   expect(h.write.mock.calls.filter(([table,action])=>table==='direct_messages'&&action==='insert')).toHaveLength(0);
  }finally{set.mockRestore();}
 });
 it('does not apply an old actor send acknowledgement to the new conversation',async()=>{
  const pending=deferred();let sent:Record<string,unknown>={};
  h.write.mockImplementation((table,action,_filters,body)=>{
   if(table==='direct_messages'&&action==='insert'){sent={...body,created_at:'2026-10-19T01:00:00Z'};return pending.promise;}
   return{data:null,error:null};
  });
  const view=()=> <MemoryRouter><DirectChat/></MemoryRouter>;const mounted=render(view());await screen.findByText('PRIVATE OLD MESSAGE');
  const input=screen.getByPlaceholderText('directChat.typeMsg');fireEvent.change(input,{target:{value:'OLD ACTOR PRIVATE SEND'}});fireEvent.keyDown(input,{key:'Enter'});
  await screen.findByRole('button',{name:'Kiểm tra tin nhắn đang chờ'});
  h.actor='new-scope';h.read.mockImplementation(table=>({data:table==='profiles'?{display_name:'NEW PEER'}:table==='direct_chats'?{id:'chat-b'}:[],error:null}));mounted.rerender(view());
  await screen.findByText('NEW PEER');const fresh=screen.getByPlaceholderText('directChat.typeMsg');fireEvent.change(fresh,{target:{value:'NEW ACTOR DRAFT'}});
  await act(async()=>pending.resolve({data:sent,error:null}));
  expect(fresh).toHaveValue('NEW ACTOR DRAFT');expect(screen.queryByText('OLD ACTOR PRIVATE SEND')).toBeNull();expect(sessionStorage.length).toBe(1);
 });
 it('hides private messages and draft when the same actor receives a new session',async()=>{
  const view=()=> <MemoryRouter><DirectChat/></MemoryRouter>;const mounted=render(view());
  await screen.findByText('PRIVATE OLD MESSAGE');fireEvent.change(screen.getByPlaceholderText('directChat.typeMsg'),{target:{value:'PRIVATE SESSION DRAFT'}});
  h.read.mockImplementation(()=>new Promise(()=>{}));h.session={access_token:'session-b'};mounted.rerender(view());
  expect(screen.queryByText('PRIVATE OLD MESSAGE')).toBeNull();expect(screen.queryByDisplayValue('PRIVATE SESSION DRAFT')).toBeNull();
 });
 it('does not duplicate a persisted message when realtime delivers the same insert twice',async()=>{
  render(<MemoryRouter><DirectChat/></MemoryRouter>);await screen.findByText('PRIVATE OLD MESSAGE');
  await waitFor(()=>expect(h.realtime).not.toBeNull());
  const message={chat_id:'chat-a',id:'message-b',sender_id:'person-a',kind:'text',content:'NEW PRIVATE MESSAGE',created_at:'2026-10-18T00:01:00Z'};
  await act(async()=>{h.realtime!({new:message});h.realtime!({new:message});});
  expect(screen.getAllByText('NEW PRIVATE MESSAGE')).toHaveLength(1);
 });
 for(const scope of ['actor','recipient'] as const){
  it(`hides prior conversation and draft immediately after ${scope} change`,async()=>{
   const view=()=> <MemoryRouter><DirectChat/></MemoryRouter>;const mounted=render(view());
   await screen.findByText('PRIVATE OLD MESSAGE');fireEvent.change(screen.getByPlaceholderText('directChat.typeMsg'),{target:{value:'PRIVATE OLD DRAFT'}});
   h.read.mockImplementation(()=>new Promise(()=>{}));h[scope]='new-scope';mounted.rerender(view());
   expect(screen.queryByText('PRIVATE OLD MESSAGE')).toBeNull();expect(screen.queryByDisplayValue('PRIVATE OLD DRAFT')).toBeNull();
  });
 }
 it('does not continue get-or-create for a recipient whose profile read arrived late',async()=>{
  const old=deferred();h.read.mockImplementation((table,filters)=>table==='profiles'&&filters.user_id==='person-a'?old.promise:Promise.resolve({data:table==='profiles'?{display_name:'NEW PERSON'}:table==='direct_chats'?{id:'chat-b'}:[],error:null}));
  const view=()=> <MemoryRouter><DirectChat/></MemoryRouter>;const mounted=render(view());
  await waitFor(()=>expect(h.read).toHaveBeenCalledWith('profiles',{user_id:'person-a'}));
  h.recipient='person-b';mounted.rerender(view());await screen.findByText('NEW PERSON');
  await act(async()=>old.resolve({data:{display_name:'OLD PERSON'},error:null}));
  expect(screen.queryByText('OLD PERSON')).toBeNull();expect(h.read.mock.calls.some(([table,filters])=>table==='direct_chats'&&filters.user_b==='person-a')).toBe(false);
 });
 it('shows a retryable read error instead of user-not-found or empty conversation',async()=>{
  h.read.mockResolvedValue({data:null,error:{message:'503 LOCAL'}});render(<MemoryRouter><DirectChat/></MemoryRouter>);
  expect(await screen.findByRole('alert')).toBeTruthy();expect(h.nav).not.toHaveBeenCalled();expect(h.write).not.toHaveBeenCalled();
 });
 it('recovers the exact conversation with an explicit read retry',async()=>{
  h.read.mockResolvedValueOnce({data:null,error:{message:'503 LOCAL'}});render(<MemoryRouter><DirectChat/></MemoryRouter>);
  await screen.findByRole('alert');fireEvent.click(screen.getByRole('button',{name:'Thử tải lại cuộc trò chuyện'}));
  await screen.findByText('PRIVATE OLD MESSAGE');expect(screen.queryByRole('alert')).toBeNull();
 });
 it('resolves a concurrent unique-pair create through the same pair read',async()=>{
  let pairReads=0;
  h.read.mockImplementation((table,filters)=>({data:table==='profiles'?{display_name:filters.user_id}:table==='direct_chats'?(++pairReads===1?null:{id:'chat-a'}):[],error:null}));
  h.write.mockImplementation((_table,action)=>action==='insert'?{data:null,error:{code:'23505',message:'pair exists'}}:{data:null,error:null});
  render(<MemoryRouter><DirectChat/></MemoryRouter>);
  await screen.findByText('directChat.noMessages');expect(pairReads).toBe(2);expect(h.error).not.toHaveBeenCalled();
 });
});
