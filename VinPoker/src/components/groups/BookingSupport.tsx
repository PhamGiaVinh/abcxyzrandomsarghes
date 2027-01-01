import {useLocation,useNavigate} from 'react-router-dom';
import {flushSync} from "react-dom";
import {recipientLabels} from '@/lib/recipientLabels';
import {bookingWindow,checkBookingPage} from '@/lib/bookingHistory';
import {ThreadFind} from './ThreadFind';
import {BookingSupportImage} from './BookingSupportImage';
import {personalBookingReads,useBookingSeen} from '@/hooks/useBookingSeen';
import {TaskWorkspace,type TaskDraftSlot} from './ClubTasks';
import {FEATURES} from '@/lib/featureFlags';
import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {z} from 'zod';
import {foldChatSearch} from '@/lib/chatSearch';
import {ChevronLeft,ChevronRight,ClipboardPlus,Inbox,Mail,Search,Send} from 'lucide-react';
import {supabase} from '@/integrations/supabase/client';
import {Button} from '@/components/ui/button';

const id=z.string().uuid();
const clubs=z.array(z.object({id,name:z.string(),owner:z.boolean()}));
const queue=z.object({club:id,owner:z.boolean(),
  agents:z.array(z.object({id,user:id,name:z.string(),enabled:z.boolean()})),
  items:z.array(z.object({id,unread:z.number().int().nonnegative().optional(),guest:z.string().nullable(),tour:z.string(),revision:z.number().int().nonnegative(),
    state:z.enum(['new','working','waiting','resolved','closed']),mine:z.boolean(),assignee:id.nullable(),canManage:z.boolean()}))});
const thread=z.array(z.object({id,request:id.nullish(),guest:z.boolean().nullable(),kind:z.string(),body:z.string().nullable(),created_at:z.string()})
  .transform(row=>({...row,id:row.id,created_at:row.created_at})));
type Queue=z.infer<typeof queue>;

// Calculate codes across all authorized tickets before applying any list filter.
function ticketCodes(items:Queue['items']){
  const labels=new Map<string,string>();
  let pending=items.map(({id})=>({id,code:id!.replace(/-/g,'').toUpperCase()}));
  for(let size=8;pending.length&&size<=32;size+=2){
    const counts=new Map<string,number>();
    for(const {code} of pending){
      const key=code.slice(-size);
      counts.set(key,(counts.get(key)??0)+1);
    }
    pending=pending.filter(({id,code})=>{
      const key=code.slice(-size);
      if(counts.get(key)!==1)return true;
      labels.set(id!, '#'+key);
      return false;
    });
  }
  return labels;
}
type Message=z.infer<typeof thread>[number];
type Action='claim'|'wait'|'resume'|'resolve'|'close'|'reply'|'transfer';
type Rpc='booking_support_queue_v2'|'booking_support_clubs_v1'|'booking_support_queue_v1'|'booking_support_thread_v1'|'booking_support_act_v1'|'set_booking_agent_v1';
class TemporarySupportError extends Error {}
function denied(error:unknown){
  return !!error&&typeof error==='object'&&'code' in error&&error.code==='42501';
}
type SupportRpc=(n:Rpc,a:Record<string,unknown>)=>PromiseLike<{data:unknown;error:unknown;status?:number}>;
async function request(name:Rpc,args:Record<string,unknown>={}){
  // A queue and its thread must both finish within one 15s refresh period.
  const write=name==='booking_support_act_v1'||name==='set_booking_agent_v1';
  let timer: ReturnType<typeof setTimeout> | undefined;
  try{
    const {data,error,status}=await Promise.race([
      (supabase as unknown as {rpc:SupportRpc}).rpc(name,args),
      new Promise<never>((_,reject)=>{
        timer=setTimeout(()=>reject(new TemporarySupportError()),write?12000:6000);
      }),
    ]);
    if(error){
      if(!denied(error)&&(status===0||status===408||status===429||status===502||status===503||status===504)){
        throw new TemporarySupportError();
      }
      throw error;
    }
    return data;
  }finally{clearTimeout(timer)}
}

type SupportProps={tabActive?:boolean;actor?:string;onAccess?:(available:boolean)=>void;visible?:boolean};
export function BookingSupport(props:SupportProps){
  return <SupportInbox key={props.actor} {...props}/>;
}

function SupportInbox({actor,onAccess,tabActive=true,visible=true}:SupportProps){
  const [attempt,reload]=useState(0);
  const {t}=useTranslation();
  const [list,setList]=useState<z.infer<typeof clubs>>([]);
  const [club,setClub]=useState('');
  const [error,setError]=useState(false);
  const [verified,setVerified]=useState(false);
  const requireChoice=useRef(false);
  // Suspend queue polling. Retry must discover the current club list first,
  // retaining the selection only if the server still returns that club.
  const queueDenied=useCallback(()=>{
    setVerified(false);
    setError(true);
  },[]);
  useLayoutEffect(()=>{
    if(!tabActive){setVerified(false);return}
    let version=0;
    let cached=false;
    const check=async()=>{
      if(cached)return;
      const current=++version;
      setVerified(false);
      if(onAccess&&document.hidden)return;
      setError(false);
      try{
        if(!navigator.onLine)throw new TemporarySupportError();
        const rows=clubs.parse(await request('booking_support_clubs_v1'));
        if(version!==current)return;
        // Once a club was selected or a choice offered, never switch clubs implicitly.
        const auto=rows.length===1&&!requireChoice.current;
        if(rows.length)requireChoice.current=true;
        setClub(previous=>rows.some(row=>row.id===previous)?previous:auto?rows[0].id:'');
        setList(rows);
        setVerified(true);
        onAccess?.(rows.length>0);
      }catch(cause){
        if(version!==current)return;
        if(!(cause instanceof TemporarySupportError)){setClub('');setList([])}
        setError(true);
        onAccess?.(false);
      }
    };
    // A history restore may not fire online or visibilitychange. Retire any
    // in-flight discovery before the browser freezes the support queue.
    const hide=(event:PageTransitionEvent)=>{
      if(!event.persisted)return;
      cached=true;
      version++;
      flushSync(()=>setVerified(false));
    };
    const show=(event:PageTransitionEvent)=>{
      if(!cached||!event.persisted)return;
      cached=false;
      void check();
    };
    window.addEventListener('pagehide',hide);
    window.addEventListener('pageshow',show);
    void check();
    // Embedded inbox discovery stays available even with no active queue.
    // Standalone queues already listen for reconnects inside ClubQueue.
    if(onAccess){
      window.addEventListener('online',check);
      window.addEventListener('offline',check);
      document.addEventListener('visibilitychange',check);
    }
    return ()=>{
      version++;
      window.removeEventListener('pagehide',hide);
      window.removeEventListener('pageshow',show);
      window.removeEventListener('online',check);
      window.removeEventListener('offline',check);
      document.removeEventListener('visibilitychange',check);
    };
  },[attempt,onAccess,tabActive]);
  const ready=verified&&tabActive&&visible&&!error;
  return <>
  {tabActive&&visible&&!verified&&!error&&<p role="status">{t('bookingSupport.loading')}</p>}
  {error&&<div hidden={onAccess?!tabActive:!visible}>
    <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
      <p className="text-sm text-foreground">{t('bookingSupport.accessError')}</p>
      <Button className="min-h-11" variant="outline" onClick={()=>reload(n=>n+1)}>{t('chatInbox.retry')}</Button>
    </div>
  </div>}
  {list.length>0&&<section hidden={!ready} className="mb-5 space-y-3 rounded-xl border bg-card p-3">
    {ready&&<>
      {!onAccess&&<h2 className="flex items-center gap-2 font-semibold"><Inbox className="size-5 text-primary"/>{t('bookingSupport.title')}</h2>}
      {!club&&<p className="text-sm font-medium text-foreground">{t('bookingSupport.chooseClub')}</p>}
      {list.length===1&&club?<p className="text-sm font-semibold text-muted-foreground [overflow-wrap:anywhere]">{list[0].name}</p>:
      <div className="flex flex-wrap gap-2">{list.map(c=><Button className="h-auto min-h-11 max-w-full whitespace-normal [overflow-wrap:anywhere]" type="button" key={c.id} aria-pressed={club===c.id}
        variant={club===c.id?'default':'outline'} onClick={()=>setClub(c.id)}>{c.name}</Button>)}</div>}
    </>}
    {club&&<ClubQueue onQueueDenied={queueDenied} embedded={!!onAccess} visible={ready} actor={actor} key={club} club={club} onDenied={()=>{setClub('');setList([]);setError(true);onAccess?.(false)}}/>}
  </section>}
  </>;
}

function ClubQueue({club,actor,visible,onDenied,onQueueDenied,embedded}:{onQueueDenied:()=>void;embedded:boolean;club:string;actor?:string;visible:boolean;onDenied:()=>void}){
  const {t,i18n}=useTranslation();
  const dateFormat=useMemo(()=>new Intl.DateTimeFormat(i18n?.language,{dateStyle:'short',timeStyle:'medium'}),[i18n?.language]);
  const [filter,setFilter]=useState<'mine'|'new'|'working'|'waiting'|'history'|'unread'>();
  const [query,setQuery]=useState('');
  const [data,setData]=useState<Queue & {checkingRevision?:boolean}>();
  const [selected,select]=useState('');
  const location=useLocation(),navigate=useNavigate();
  const visit=useRef<{id:string;from:string;token:string;top:number}>();
  const returnRow=useRef<HTMLButtonElement>(null);
  const [messages,setMessages]=useState<Message[]>([]);
  // This ref only exists when the server grants recipients in the active club.
  // The action targets the existing booking form and never receives the guest payload.
  const taskDraft=useRef<TaskDraftSlot>({});
  const [taskForm,setTaskForm]=useState<HTMLDetailsElement|null>(null);
  const [sourceId,setSourceId]=useState<string>();
  const attachForm=useCallback((form:HTMLDetailsElement|null)=>{
    setTaskForm(form);
    if(!form)setSourceId(undefined);
  },[]);
  const source=sourceId?messages.find(m=>m.id===sourceId&&m.guest&&m.kind==='text'):undefined;
  function openTaskForm(id:string){
    if(!taskForm?.isConnected||taskForm.closest('fieldset:disabled'))return;
    setSourceId(id);
    taskForm.open=true;
    taskForm.querySelector<HTMLSelectElement>('select[name="member"]')?.focus({preventScroll:true});
    taskForm.scrollIntoView?.({block:'nearest'});
  }
  const findRows=useMemo(()=>messages.map(m=>({id:m.id,kind:m.kind,content:m.kind==='text'?m.body:null})),[messages]);
  const [older,setOlder]=useState(false);
  const list=useRef<HTMLDivElement>(null);
  const anchor=useRef<number|null>(null),pinned=useRef(true),lastPage=useRef<Message>();
  const [unseen,setUnseen]=useState(false);
  const firstId=messages[0]?.id,lastId=messages.at(-1)?.id;
  useLayoutEffect(()=>{
    const area=list.current;
    if(!area||!lastId)return;
    if(anchor.current!==null){
      area.scrollTop=area.scrollHeight-anchor.current;
      anchor.current=null;
    }else{
      if(pinned.current)area.scrollTop=area.scrollHeight;
      pinned.current=area.scrollHeight-area.scrollTop-area.clientHeight<36;
      setUnseen(!pinned.current);
    }
  },[lastId,firstId]);
  const [acting,setBusy]=useState(false);
  const busy=acting||!!data?.checkingRevision;
  const [failed,setFailed]=useState(false);
  const [changed,setChanged]=useState<false|true|'claimConflict'>(false);
  const [body,setBody]=useState('');
  const [handoff,setHandoff]=useState<{user:string;staff:string;label:string;revision:number}>();
  const target=handoff?.user??'';
  const mounted=useRef(false),epoch=useRef(0),locked=useRef<false|'write'|'history'>(false);
  const queuePoll=useRef(0);
  const historyRead=useRef<{scope:string;result:ReturnType<typeof bookingWindow<Message>>}>();
  const retry=useRef({payload:'',key:''});
  // A workflow change must not replace the identity of a reply awaiting confirmation.
  const pendingReply=useRef<{chat:string;body:string;revision:number;key:string}>();
  // Memory only. Each queue instance belongs to one actor and one club.
  const drafts=useRef(new Map<string,{body:string;command:typeof pendingReply.current}>());
  const clearReply=useCallback(()=>{
    setBody('');
    pendingReply.current=undefined;
    retry.current={payload:'',key:''};
  },[]);
  const hideQueue=useCallback((cause:unknown)=>{
    historyRead.current=undefined;
    setData(undefined);setMessages([]);setFailed(true);setHandoff(undefined);
    lastPage.current=undefined;anchor.current=null;setOlder(false);
    if(!(cause instanceof TemporarySupportError)){
      drafts.current.clear();taskDraft.current={};
      setQuery('');setFilter(undefined);
      clearReply();
    }
  },[clearReply]);
  const item=data?.items.find(i=>i.id===selected);
  useBookingSeen(list,actor,club,item?.id,messages,onDenied);
  const refresh=useCallback(async()=>{
    const stamp=epoch.current, poll=++queuePoll.current;
    const current=()=>mounted.current&&stamp===epoch.current&&poll===queuePoll.current;
    let queueVerified=false;
    try{
      const result=queue.parse(await request(personalBookingReads?'booking_support_queue_v2':'booking_support_queue_v1',{p_club:club}));
      if(result.club!==club||(personalBookingReads&&result.items.some(i=>i.unread===undefined)))throw new Error('support_scope');
      if(!current())return;
      queueVerified=true;
      result.agents=recipientLabels(result.agents);
      const active=result.items.find(i=>i.id===selected);
      const writable=new Set(result.items.filter(i=>i.mine&&(i.state==='working'||i.state==='waiting')).map(i=>i.id));
      for(const key of drafts.current.keys())if(!writable.has(key))drafts.current.delete(key);
      if(selected&&!writable.has(selected))clearReply();
      // A manager may transfer a ticket without owning the reply draft.
      // A new revision or a different staff link requires a fresh choice.
      setHandoff(choice=>choice&&active&&active.revision===choice.revision&&
        (active.mine||active.canManage)&&['working','waiting'].includes(active.state)&&
        active.assignee!==choice.user&&result.agents.some(a=>a.enabled&&a.id===choice.staff&&a.user===choice.user&&a.name===choice.label)
        ?choice:undefined);
      // Remove obsolete controls immediately, even when the thread read stalls.
      if(selected)setData(previous=>{
        const prior=previous?.items.find(i=>i.id===selected);
        if(!prior)return previous;
        return !active||prior.mine!==active.mine||prior.canManage!==active.canManage||
          prior.assignee!==active.assignee||prior.state!==active.state?undefined:
            {...previous,agents:result.agents,checkingRevision:prior.revision!==active.revision};
      });
      // Check authority on every poll. Only share the paged read for the same
      // assignment and revision, so a slow catch-up can finish between polls.
      const scope=active&&JSON.stringify([stamp,selected,active.revision,active.assignee,
        active.mine,active.canManage,active.state]);
      if(scope&&historyRead.current?.scope!==scope){
        const valid=():boolean=>mounted.current&&stamp===epoch.current&&historyRead.current?.result===result;
        const result:ReturnType<typeof bookingWindow<Message>>=Promise.resolve().then(()=>bookingWindow<Message>(lastPage.current,async before=>{
          const rows=thread.parse(await request('booking_support_thread_v1',{
            p_club:club,p_chat:selected,...(before?{p_before:before.id}:{})
          }));
          return {rows,more:rows.length===60};
        },valid));
        historyRead.current={scope,result};
      }
      const batch=scope?await historyRead.current?.result:{rows:[],more:false};
      if(!batch||!current())return;
      historyRead.current=undefined;
      const page=batch.rows;
      if(!lastPage.current)setOlder(batch.more);
      lastPage.current=page.at(-1);
      setData(result);setFailed(false);
      // A confirmed handoff supersedes the old claim conflict, never an uncertain reply.
      if(active?.mine)setChanged(prior=>prior==='claimConflict'?false:prior);
      const sent=pendingReply.current;
      if(sent&&sent.chat===selected&&page.some(m=>m.request===sent.key)){
        const confirmed=sent.body;
        setBody(draft=>draft.trim()===confirmed?'':draft);
        drafts.current.delete(selected);
        setChanged(false);
        pendingReply.current=undefined;
      }
      if(!active){taskDraft.current={};setMessages([]);setOlder(false);if(selected){select('');setBody('');}}
      else setMessages(previous=>{
        const overlap=previous.findIndex(m=>m.id===page[0]?.id);
        return overlap>0?[...previous.slice(0,overlap),...page]:page;
      });

    }catch(cause){
      if(!current())return;
      hideQueue(cause);
      // A closed thread can also return 42501. Only a queue refusal
      // invalidates the club selection.
      if(!queueVerified&&denied(cause))onQueueDenied();
    }
  },[club,selected,clearReply,hideQueue,onQueueDenied]);
  useEffect(()=>{
    // Recheck the assignment on return even if an older page is still in flight.
    // Writes keep their lock until the original command has settled.
    const releaseHistory=()=>{
      if(locked.current==='history'){locked.current=false;setBusy(false)}
    };
    if(!visible){
      releaseHistory();
      lastPage.current=undefined;
      anchor.current=null;
      setData(undefined);setMessages([]);setOlder(false);setHandoff(undefined);
      return;
    }
    mounted.current=true;
    const check=()=>{
      if(document.visibilityState!=='visible'||!navigator.onLine){
        releaseHistory();
        historyRead.current=undefined;
        epoch.current++;lastPage.current=undefined;anchor.current=null;setOlder(false);setMessages([]);setData(undefined);setFailed(!navigator.onLine);
      }else if(!locked.current)void refresh();
    };
    check();
    const timer=window.setInterval(check,15000);
    if(!embedded){
      window.addEventListener('online',check);window.addEventListener('offline',check);
      document.addEventListener('visibilitychange',check);
    }
    return ()=>{historyRead.current=undefined;mounted.current=false;epoch.current++;clearInterval(timer);
      window.removeEventListener('online',check);window.removeEventListener('offline',check);
      document.removeEventListener('visibilitychange',check)};
  },[refresh,visible,embedded]);
  const open=useCallback((chat:string)=>{
    if(locked.current)return;
    if(selected&&body.trim()&&item?.mine){
      drafts.current.set(selected,{body,command:pendingReply.current});
    }
    if(chat!==selected)taskDraft.current={};
    if(chat)setData(undefined);
    const draft=drafts.current.get(chat);
    drafts.current.delete(chat);
    pendingReply.current=draft?.command;
    retry.current={payload:'',key:''};
    epoch.current++;lastPage.current=undefined;anchor.current=null;pinned.current=true;
    setUnseen(false);select(chat);setMessages([]);setHandoff(undefined);setBody(draft?.body??'');setChanged(false);setOlder(false);
  },[body,item?.mine,selected]);
  function enter(chat:string,row:HTMLButtonElement){
    if(locked.current)return;
    // History carries only an opaque handle. The ticket stays in this actor/club instance.
    const token=crypto.randomUUID();
    visit.current={id:chat,from:location.key,token,top:row.getBoundingClientRect().top};
    navigate({pathname:location.pathname,search:location.search,hash:location.hash},
      {state:{...location.state,supportVisit:token},preventScrollReset:true});
    open(chat);
  }
  function back(){
    if(visit.current&&location.state?.supportVisit===visit.current.token)navigate(-1);
    else open('');
  }
  useLayoutEffect(()=>{
    const origin=visit.current;
    if(!origin||location.key!==origin.from||busy)return;
    // Browser Back must follow the same draft and request cleanup as the header.
    if(selected){open('');return}
    if(!visible||!data||failed)return;
    const row=returnRow.current;
    if(!row){visit.current=undefined;return}
    row.focus({preventScroll:true});
    const frame=requestAnimationFrame(()=>{
      if(!row.isConnected||visit.current!==origin)return;
      visit.current=undefined;
      const delta=row.getBoundingClientRect().top-origin.top;
      if(Math.abs(delta)>1)window.scrollBy(0,delta);
    });
    return ()=>cancelAnimationFrame(frame);
  },[location.key,selected,busy,visible,data,failed,open]);
  async function mutate(action:Action|'grant',agent?:Queue['agents'][number]){
    if(locked.current||data?.checkingRevision||(!item&&!agent))return;
    historyRead.current=undefined;
    locked.current='write';setBusy(true);setChanged(false);epoch.current++;
    try{
      if(agent){
        if(await request('set_booking_agent_v1',{p_club:club,p_staff:agent.id,p_user:agent.user,p_enabled:!agent.enabled})!==true)throw new Error('grant');
      }else if(item){
        const args={p_club:club,p_chat:item.id,p_revision:item.revision,p_action:action,
          p_target:action==='transfer'?target:null,p_body:action==='reply'?body.trim():null};
        let key:string;
        if(action==='reply'){
          const text=body.trim();
          const prior=pendingReply.current;
          const command=prior&&prior.chat===item.id&&prior.body===text?prior:
            {chat:item.id,body:text,revision:item.revision,key:crypto.randomUUID()};
          pendingReply.current=command;
          // The server checks replay before comparing the current revision.
          args.p_revision=command.revision;
          key=command.key;
        }else{
          const payload=JSON.stringify(args);
          if(retry.current.payload!==payload)retry.current={payload,key:crypto.randomUUID()};
          key=retry.current.key;
        }
        const rev=await request('booking_support_act_v1',{...args,p_request:key});
        if(rev!==args.p_revision+1)throw new Error('revision');
        retry.current={payload:'',key:''};
        if(action==='reply'){pendingReply.current=undefined;pinned.current=true;setBody('');setUnseen(false)}
        setHandoff(undefined);
      }
    }catch(error){
      if(action==='reply'&&typeof error==='object'&&error!==null&&
        'code' in error&&error.code==='40001'&&'message' in error&&error.message==='booking_changed'){
        // No matching event exists. Keep the draft for a new manual send.
        pendingReply.current=undefined;
      }
      const conflict=action==='claim'&&typeof error==='object'&&error!==null&&'code' in error&&error.code==='40001';
      setChanged(conflict?'claimConflict':true);
    }
    finally{
      if(mounted.current&&document.visibilityState==='visible'&&navigator.onLine)await refresh();
      locked.current=false;setBusy(false);
    }
  }
  async function loadOlder(){
    if(!messages.length||locked.current||data?.checkingRevision)return;
    historyRead.current=undefined;
    const stamp=++epoch.current;
    locked.current='history';setBusy(true);
    try{
      const page=thread.parse(await request('booking_support_thread_v1',{p_club:club,p_chat:selected,p_before:messages[0].id}));
      if(stamp===epoch.current){
        checkBookingPage(page,messages[0]);
        if(page.length&&list.current)anchor.current=list.current.scrollHeight-list.current.scrollTop;
        setMessages([...page,...messages]);setOlder(page.length===60);
      }
    }catch(cause){if(stamp===epoch.current)hideQueue(cause)}
    finally{if(stamp===epoch.current){locked.current=false;setBusy(false)}}
  }
  const codes=useMemo(()=>ticketCodes(data?.items??[]),[data?.items]);
  if(!visible)return null;
  if(failed)return <div role="alert">{t('bookingSupport.unavailable')} <Button variant="outline" onClick={()=>void refresh()}>{t('chatInbox.retry')}</Button></div>;
  if(!data)return <p role="status">{t('bookingSupport.loading')}</p>;
  const agentName=(uid:string|null)=>data.agents.find(a=>a.user===uid)?.name;
  const recipients=data.agents.filter(a=>a.enabled&&a.user!==item?.assignee);
  const taken=changed==='claimConflict'&&item&&!item.mine&&item.assignee&&['working','waiting'].includes(item.state);
  const pending=data.items.filter(i=>i.state!=='resolved'&&i.state!=='closed');
  const filters=['new','working','waiting'] as const;
  const mine=pending.filter(i=>i.mine);
  const matches=(i:Queue['items'][number],key:typeof filters[number]|'mine')=>key==='mine'?i.mine:i.state===key;
  const unread=personalBookingReads?data.items.filter(i=>i.unread):[];
  const subset=filter==='history'?data.items.filter(i=>i.state==='resolved'||i.state==='closed')
    :filter==='unread'?unread:filter?pending.filter(i=>matches(i,filter)):pending;
  const search=foldChatSearch(query.trim());
  const rows=search?subset.filter(i=>[codes.get(i.id),i.guest,i.tour,i.assignee&&agentName(i.assignee)]
    .some(text=>text&&foldChatSearch(text).includes(search))):subset;
  const button=(action:Action)=><Button disabled={busy} variant={action==='claim'?'default':'outline'}
    onClick={()=>void mutate(action)}>{t('bookingSupport.'+action)}</Button>;
  return <div className="space-y-3" aria-busy={busy}>
    {changed&&<p role="alert" className="text-sm">{t(taken?'bookingSupport.claimTaken':'bookingSupport.changed')}</p>}
    {!item?<>
    <label className="flex min-h-11 items-center gap-2 rounded-xl border bg-background px-3 focus-within:ring-2 focus-within:ring-primary">
      <Search aria-hidden className="size-4 shrink-0 text-muted-foreground"/>
      <input type="search" className="min-w-0 flex-1 bg-transparent text-base outline-none" autoComplete="off"
        aria-label={t('bookingSupport.find')} placeholder={t('bookingSupport.findShort')} value={query} onChange={e=>setQuery(e.target.value)}/>
    </label>
    {personalBookingReads&&<button type="button" aria-pressed={filter==='unread'}
      onClick={()=>setFilter(filter==='unread'?undefined:'unread')}
      className="flex min-h-11 w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm font-medium aria-pressed:bg-[#831326] aria-pressed:text-white">
      <Mail aria-hidden className="size-4 shrink-0"/>
      {t('inboxSummary.totals',{count:unread.reduce((total,i)=>total+i.unread!,0),conversations:unread.length})}
    </button>}
    <div className="flex flex-wrap gap-1 [&>button]:h-auto [&>button]:min-h-11 [&>button]:whitespace-normal [&>button]:px-2">
      <Button variant={filter?'ghost':'secondary'} aria-pressed={!filter} onClick={()=>setFilter(undefined)}>{t('bookingSupport.pending')} · {pending.length}</Button>
      {(mine.length>0||filter==='mine')&&<Button variant={filter==='mine'?'secondary':'ghost'}
        aria-pressed={filter==='mine'} onClick={()=>setFilter('mine')}>
        {t('bookingSupport.assignedToMe')} · {mine.length}
      </Button>}
      <Button variant={filter==='history'?'secondary':'ghost'} aria-pressed={filter==='history'} onClick={()=>setFilter('history')}>{t('bookingSupport.history')}</Button>
    </div>
    {filter!=='history'&&filter!=='unread'&&(pending.length>1||filter)&&<div className="grid grid-cols-3 divide-x divide-border overflow-hidden rounded-xl border bg-muted/30 dark:bg-[#190e11]">
      {filters.map(key=>{
        const count=pending.filter(i=>matches(i,key)).length;

        return <button key={key} type="button" aria-pressed={filter===key}
          disabled={!count&&key!==filter}
          className="flex min-w-0 flex-col items-start gap-1 px-2 py-2 text-left text-xs [overflow-wrap:anywhere] aria-pressed:bg-[#831326] aria-pressed:text-white disabled:opacity-60 focus-visible:outline-offset-[-3px]"
          onClick={()=>setFilter(filter===key?undefined:key)}>
          <strong className="text-lg tabular-nums">{count}</strong>{t('bookingSupport.'+key)}
        </button>;
      })}
    </div>}
    {rows.length===0&&<p className="text-sm text-muted-foreground">{t(search?'bookingSupport.noMatch':'bookingSupport.empty')}</p>}
    <div className="divide-y">{rows.map(i=><button key={i.id} className="flex w-full items-center justify-between gap-2 py-3 text-left hover:bg-muted/40" ref={visit.current?.id===i.id?returnRow:undefined} onClick={event=>enter(i.id,event.currentTarget)}>
      <span className="min-w-0 break-words"><strong>{i.guest||t('bookingChat.defaultPlayer')}</strong>{' '}
          <bdi className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">{codes.get(i.id)}</bdi><span className="block text-sm text-muted-foreground">{i.tour}</span>
        <span className="text-sm">{t('bookingSupport.'+i.state)}{i.assignee&&' · '+(i.mine?t('bookingSupport.mine'):agentName(i.assignee)||t('bookingSupport.manager'))}</span></span>
      {personalBookingReads&&!!i.unread&&<span className="ml-auto shrink-0 rounded-full bg-[#96152a] px-2 py-1 text-xs font-semibold text-white" aria-label={t('bookingSeen.unread',{count:i.unread})}>{i.unread>99?'99+':i.unread}</span>}
      <ChevronRight className="size-4 shrink-0"/></button>)}</div>
    {data.owner&&<details><summary className="cursor-pointer py-2 font-medium">{t('bookingSupport.grants')}</summary>
      {data.agents.map(a=><div key={a.id} className="flex items-center justify-between gap-2 py-1"><span className="min-w-0 [overflow-wrap:anywhere]">{a.name}</span>
        <Button disabled={busy} variant="outline" onClick={()=>void mutate('grant',a)}>{t(a.enabled?'bookingSupport.revoke':'bookingSupport.grant')}</Button></div>)}</details>}
    </>:<>
      <div className="relative flex min-h-11 items-center gap-1">
        <Button disabled={busy} variant="ghost" aria-label={t('common.back')} className="size-11 shrink-0 p-0" onClick={back}>
          <ChevronLeft className="size-4"/>
        </Button>
        <h3 className="min-w-0 [overflow-wrap:anywhere]">
          <strong>{item.guest||t('bookingChat.defaultPlayer')}</strong>{' '}
          <bdi className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">{codes.get(item.id)}</bdi>
          <span className="block text-sm text-muted-foreground">{item.tour}</span>
        </h3>
        <ThreadFind key={item.id} history={list} messages={findRows}
          paging={{more:older,busy,failed:false,load:loadOlder}}/>
      </div>
      <p className="text-sm">{t('bookingSupport.'+item.state)}{item.assignee&&' · '+(item.mine?t('bookingSupport.mine'):agentName(item.assignee)||t('bookingSupport.manager'))}</p>
      {personalBookingReads&&item.state==='new'&&<p className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">{t('bookingSeen.unclaimed')}</p>}
      <div ref={list} onScroll={e=>{
        const el=e.currentTarget;
        pinned.current=el.scrollHeight-el.scrollTop-el.clientHeight<36;
        if(pinned.current)setUnseen(false);
      }} className="max-h-[45dvh] [overflow-anchor:none] space-y-3 overflow-y-auto rounded-xl bg-muted/40 p-2 dark:bg-[#180e11]">
        {older&&<Button disabled={busy} variant="ghost" onClick={()=>void loadOlder()}>{t('bookingSupport.older')}</Button>}
        {messages.map(m=>{
          const image=FEATURES.bookingSupportImages && actor && m.kind==='image';
          return <div key={m.id} data-find-id={m.id} data-booking-incoming={personalBookingReads&&m.guest&&m.kind!=='image'?m.id:undefined}
            className={'w-fit max-w-[90%] [overflow-wrap:anywhere] '+(m.guest?'':'ml-auto text-right')}>
            <div data-find-text className={'whitespace-pre-wrap rounded-2xl px-3 py-2 text-left '+(m.guest?'rounded-bl-sm bg-card dark:bg-[#342729]':'rounded-br-sm bg-[#ab172d] text-white')}>
            {image&&actor ? <BookingSupportImage onDenied={onDenied} actor={actor} club={club} chat={item.id} message={m.id} incoming={m.guest===true}/>
              : m.body??t('bookingSupport.attachment')}
            </div>
            <div className={m.guest?"flex flex-wrap items-center gap-x-2":"text-right"}>
            {Number.isFinite(Date.parse(m.created_at))&&<time className="px-1 text-[11px] text-muted-foreground dark:text-[#d1bcb5]" dateTime={m.created_at}>
              {dateFormat.format(new Date(m.created_at))}
            </time>}
            {taskForm&&m.guest===true&&m.kind==='text'&&<button
              type="button" aria-pressed={source?.id===m.id} onClick={()=>openTaskForm(m.id)} disabled={busy}
              aria-label={t('clubTasks.create')+(Number.isFinite(Date.parse(m.created_at))?' · '+dateFormat.format(new Date(m.created_at)):'')}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-[#841226] hover:bg-muted dark:text-[#f0ca8d] aria-pressed:bg-primary/15 aria-pressed:ring-1 aria-pressed:ring-current">
              <ClipboardPlus aria-hidden className="size-4 shrink-0"/>{t('clubTasks.create')}
            </button>}
            </div>
          </div>;
        })}
      </div>
      {FEATURES.clubTasks&&<TaskWorkspace draftSlot={taskDraft.current} key={item.id} club={club} booking={item.id} bookingCode={codes.get(item.id)} composerRef={attachForm}
        bookingSource={source?{id:source.id,at:source.created_at}:undefined} clearSource={()=>setSourceId(undefined)}/>}
      {unseen&&<Button variant="secondary" onClick={()=>{if(list.current)list.current.scrollTop=list.current.scrollHeight;pinned.current=true;setUnseen(false)}}>↓ {t('bookingSupport.more')}</Button>}
      {item.mine&&['working','waiting'].includes(item.state)&&<form className="flex items-end gap-2" onSubmit={e=>{e.preventDefault();if(body.trim())void mutate('reply')}}>
        <textarea rows={2} className="min-h-11 min-w-0 flex-1 rounded-2xl border bg-background px-3 py-2 text-base" maxLength={2000} disabled={busy} value={body} onChange={e=>setBody(e.target.value)} aria-label={t('bookingSupport.reply')} placeholder={t('bookingSupport.reply')}/>
        <Button className="size-11 shrink-0 rounded-full bg-[#a4142a] p-0 text-white hover:bg-[#851023]" disabled={busy||!body.trim()} aria-label={t('bookingSupport.reply')}><Send className="size-4"/></Button></form>}
      <div className="flex flex-wrap gap-2">
        {item.state==='new'&&button('claim')}
        {(item.mine||item.canManage)&&item.state!=='new'&&<>
          {item.state==='working'?button('wait'):button('resume')}
          {item.state==='resolved'&&button('close')}
          {['working','waiting'].includes(item.state)&&<>{button('resolve')}
            {recipients.length>0&&<select className="max-w-full rounded-lg border bg-background p-2" aria-label={t('bookingSupport.transfer')} value={target} disabled={busy} onChange={e=>{
                const next=recipients.find(a=>a.user===e.target.value);
                setHandoff(next?{user:next.user,staff:next.id,label:next.name,revision:item.revision}:undefined);
              }}>
              <option value="">{t('bookingSupport.transfer')}</option>{recipients.map(a=><option key={a.id} value={a.user}>{a.name}</option>)}
            </select>}{recipients.some(a=>a.user===target)&&button('transfer')}</>}
        </>}
      </div>
    </>}
  </div>;
}
