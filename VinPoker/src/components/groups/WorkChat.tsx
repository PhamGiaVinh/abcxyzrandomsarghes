import {WorkDraftScope,type Draft} from './WorkDraftScope';
import { useInboxTime } from "@/hooks/useInboxTime";
import {useLocation,useNavigate} from 'react-router-dom';
import {threadField,threadHeader,threadSend,threadFrame,useThreadViewport} from '@/hooks/useThreadScreen';
import {useThreadReply} from './ThreadReply';
import {foldChatSearch} from '@/lib/chatSearch';
import {ThreadFind} from './ThreadFind';
import {useContext,useEffect,useId,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {ChevronLeft,Send,ClipboardPlus,Loader2,RotateCw,Search} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {z} from 'zod';
import {Button} from '@/components/ui/button';
import {supabase} from '@/integrations/supabase/client';
import {FEATURES} from '@/lib/featureFlags';
import {TaskWorkspace,type TaskDraftSlot,type WorkRecipient} from './ClubTasks';

const room=z.object({key:z.string(),label:z.string(),at:z.string().nullish(),last:z.string().nullable(),writable:z.boolean(),canAssign:z.boolean(),unread:z.number().int().nonnegative()});
const seq=z.number().int().positive().safe();
const quote=z.object({seq,body:z.string().max(320),name:z.string().nullable(),mine:z.boolean()}).strict();
const message=z.object({seq,first_unread:seq.nullish(),reply:quote.nullish(),body:z.string(),sent_at:z.string(),mine:z.boolean(),name:z.string().nullable(),request:z.string().uuid().nullable()});
type Room=z.infer<typeof room>;
type Message=z.infer<typeof message>;
type Position={seq:number;offset:number;latest:number};
type Props={recipients?:WorkRecipient[];club:string;clubName?:string;actor:string;beforeRooms?:React.ReactNode;section?:'exchange'|'notice'|'hidden'};
class DeniedWorkError extends Error {}
class TemporaryWorkError extends Error {}
type WorkRpc = (name:string,args:Record<string,unknown>) => PromiseLike<{
  data:unknown; error:unknown; status?:number;
}>;
async function call(n:'work_page_v2'|'work_reply_v1'|'work_send_v1'|'work_seen_v1'|'work_inbox_v1'|'work_page_v1',args:Record<string,unknown>){
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // End the local wait, never resubmit a write on timeout. The same UUID
    // reconciles a late acknowledgement with the next page or a manual retry.
    const {data,error,status}=await Promise.race([
      (supabase as unknown as {rpc:WorkRpc}).rpc(n,args),
      new Promise<never>((_,reject)=>{
        timer=setTimeout(()=>reject(new TemporaryWorkError()),12_000);
      }),
    ]);
    if(error){
      const denied=typeof error==='object' && 'code' in error && error.code==='42501';
      if(denied || status===401 || status===403)throw new DeniedWorkError();
      if(status===0||status===408||status===429||status===502||status===503||status===504){
        throw new TemporaryWorkError();
      }
      throw error;
    }
    return data;
  } catch(cause) {
    if(cause instanceof TypeError || (cause instanceof DOMException && cause.name==='AbortError')){
      throw new TemporaryWorkError();
    }
    throw cause;
  } finally {clearTimeout(timer)}
}
export function WorkChat(props:Props){
  return <Workspace key={props.club+':'+props.actor} {...props}/>;
}

function Workspace({club,clubName,actor,section,beforeRooms,recipients}:Props){
  const {t}=useTranslation();
  const stamp=useInboxTime();
  const [rooms,setRooms]=useState<Room[]>([]);
  const location=useLocation(),navigate=useNavigate();
  const [visit,setVisit]=useState<{key:string;token:string;from:string;top:number}>();
  const list=useRef<HTMLDivElement>(null);
  const selected=visit&&location.state?.workVisit===visit.token?visit.key:undefined;
  function open(key:string,button:HTMLButtonElement){
    // Only an opaque handle goes into browser history. The room stays in this workspace.
    const token=crypto.randomUUID();
    setVisit({key,token,from:location.key,top:button.getBoundingClientRect().top});
    navigate({pathname:location.pathname,search:location.search,hash:location.hash},
      {state:{...location.state,workVisit:token},preventScrollReset:true});
  }
  const [error,setError]=useState(false);
  const [tick,update]=useState(0);
  const [retry,reload]=useState(0);
  const inboxVersion=useRef(0);
  const positions=useRef(new Map<string,Position>());
  const taskDraft=useRef<TaskDraftSlot>({});
  useLayoutEffect(()=>{
    if(taskDraft.current.draft?.origin?.room!==selected)delete taskDraft.current.draft;
    if(taskDraft.current.creates?.room!==selected)delete taskDraft.current.creates;
  },[selected]);
  const scope=useContext(WorkDraftScope);
  const slot=scope?.actor===actor && scope.club===club ? scope : null;
  const activeRoom=useRef<string>();
  const drafts=useRef(slot?.drafts??new Map<string,Draft>());
  // A send started before a route switch may settle after the next mount.
  useLayoutEffect(()=>{
    if(!slot)return;
    const sync=()=>update(n=>n+1);
    const revoke=(event:Event)=>{
      inboxVersion.current++;
      setRooms([]);
      // A send from an earlier mount can fail after a different room opens.
      // Hide it until a fresh inbox confirms access, keeping its visit and draft.
      if(event instanceof CustomEvent && activeRoom.current && activeRoom.current!==event.detail){
        positions.current.delete(event.detail);
        reload(n=>n+1);
        return;
      }
      setVisit(undefined);setError(true);resetFilters();
    };
    slot.events.addEventListener('settled',sync);
    slot.events.addEventListener('denied',revoke);
    return ()=>{
      slot.events.removeEventListener('settled',sync);
      slot.events.removeEventListener('denied',revoke);
    };
  },[slot]);
  const visible = section ? rooms.filter(r => (r.key === "notice") === (section === "notice")) : rooms;
  const identities=useMemo(()=>{
    const byRoom=new Map<string,string>();
    for(const person of recipients??[]){
      const key='dm:'+person.user;
      const identity=person.name+' · '+t('clubTasks.'+person.dept);
      const previous=byRoom.get(key);
      byRoom.set(key,previous?previous+' / '+identity:identity);
    }
    return byRoom;
  },[recipients,t]);
  function label(r:Room){
    if(r.key==='notice')return t('workChat.notice');
    if(r.key.startsWith('dept:'))return t('clubTasks.'+r.label);
    return r.canAssign ? identities.get(r.key)??r.label : r.label;
  }
  const [query,setQuery]=useState('');
  const [unreadOnly,setUnreadOnly]=useState(false);
  function resetFilters(){setQuery('');setUnreadOnly(false)}
  const term=foldChatSearch(query.trim());
  const filtered=visible.filter(r=>(!unreadOnly||r.unread>0)&&(!term||foldChatSearch(label(r)).includes(term)||(r.key.startsWith("dm:")&&foldChatSearch(r.label).includes(term))));
  useLayoutEffect(()=>{setVisit(undefined);resetFilters()},[section]);
  const restored=useRef<string>();
  const returning=visit?.from===location.key;
  const rowIndex=returning?filtered.findIndex(room=>room.key===visit?.key):-1;
  useLayoutEffect(()=>{
    if(!returning){restored.current=undefined;return}
    if(!visit||rowIndex<0||restored.current===visit.token)return;
    const row=list.current?.children[rowIndex] as HTMLButtonElement|undefined;
    if(!row)return;
    row.focus({preventScroll:true});
    const frame=requestAnimationFrame(()=>{
      if(!row.isConnected)return;
      restored.current=visit.token;
      const diff=row.getBoundingClientRect().top-visit.top;
      if(Math.abs(diff)>1)window.scrollBy(0,diff);
    });
    return ()=>cancelAnimationFrame(frame);
  },[returning,visit,rowIndex]);
  const current=visible.find(r=>r.key===selected);
  useLayoutEffect(()=>{
    activeRoom.current=current?.key;
    return ()=>{activeRoom.current=undefined};
  },[current?.key]);
  useEffect(()=>{
    let alive=true,queued=false;
    let reading:number|undefined;
    const refresh=async()=>{
      if(document.hidden||!navigator.onLine){
        inboxVersion.current++;
        queued=false;
        setRooms([]);setError(!navigator.onLine);return;
      }
      // Signals carry no content. Share one read and catch up once after a burst.
      // Offline and thread denials invalidate the generation immediately.
      if(reading===inboxVersion.current){queued=true;return}
      const generation=++inboxVersion.current;
      reading=generation;
      queued=false;
      try{
        const rows=z.array(room).parse(await call('work_inbox_v1',{p_club:club}));
        if(!alive||inboxVersion.current!==generation)return;
        for(const key of drafts.current.keys())if(!rows.some(r=>r.key===key && r.writable))drafts.current.delete(key);
        for(const key of positions.current.keys())if(!rows.some(r=>r.key===key))positions.current.delete(key);
        setVisit(v=>rows.some(r=>r.key===v?.key)?v:undefined);
        if(!rows.some(r=>r.canAssign&&r.key===taskDraft.current.draft?.origin?.room))delete taskDraft.current.draft;
        if(!rows.some(r=>r.canAssign&&r.key===taskDraft.current.creates?.room))delete taskDraft.current.creates;
        setRooms(rows);setError(false);update(n=>n+1);
      }catch(cause){
        if(!alive||generation!==inboxVersion.current)return;
        setRooms([]);
        setError(true);
        // Hide all content. Keep unsent text in this actor/club instance only
        // until a successful inbox read revalidates writable rooms.
        if(!(cause instanceof TemporaryWorkError)){
          queued=false;
          resetFilters();setVisit(undefined);
          drafts.current.clear();positions.current.clear();taskDraft.current={};
        }
      }finally{
        if(alive&&generation===inboxVersion.current){
          reading=undefined;
          if(queued)void refresh();
        }
      }
    };
    const trigger=()=>{if(alive)void refresh()};
    trigger();
    const channel=supabase.channel('work:'+club+':'+actor+':'+crypto.randomUUID())
      .on('postgres_changes',{event:'*',schema:'public',table:'work_chat_signal_v1',filter:'actor=eq.'+actor},
        event=>{if('club_id' in event.new&&event.new.club_id===club)trigger()})
      .subscribe(state=>{if(state==='SUBSCRIBED')trigger()});
    const timer=setInterval(trigger,15000);
    document.addEventListener('visibilitychange',trigger);
    window.addEventListener('offline',trigger);window.addEventListener('online',trigger);
    return ()=>{alive=false;clearInterval(timer);void supabase.removeChannel(channel);
      document.removeEventListener('visibilitychange',trigger);window.removeEventListener('online',trigger);window.removeEventListener('offline',trigger)};
  },[club,actor,retry]);
  if(section==="hidden")return null;
  if(error)return <>{beforeRooms}<Button className="h-auto min-h-11 max-w-full whitespace-normal" variant="outline" onClick={()=>reload(n=>n+1)}>
    <span className="min-w-0 [overflow-wrap:anywhere]">{t('workChat.title')} · <span>{t('clubTasks.retry')}</span></span>
  </Button></>;
  if(current)return <Thread taskDraft={taskDraft.current} key={selected+":"+current.writable} club={club} channel={current} title={label(current)} tick={tick}
    clubName={clubName} settled={()=>{
      if(slot)slot.events.dispatchEvent(new Event('settled'));
      else if(activeRoom.current===current.key)update(n=>n+1);
    }} denied={()=>{
      inboxVersion.current++;
      taskDraft.current={};
      drafts.current.delete(current.key);positions.current.delete(current.key);
      if(slot && !activeRoom.current)slot.events.dispatchEvent(new CustomEvent('denied',{detail:current.key}));
      if(activeRoom.current!==current.key){
        setRooms(list=>list.filter(room=>room.key!==current.key));
        setVisit(v=>v?.key===current.key?undefined:v);
        return;
      }
      resetFilters();setRooms([]);setVisit(undefined);setError(true);
    }} positions={positions.current} drafts={drafts.current} back={()=>navigate(-1)}/>;
  return <>{beforeRooms}
    {!!visible.length&&section!=='notice'&&<div className="flex flex-wrap items-center gap-2 py-2">
      <label className="flex min-h-11 min-w-0 flex-[1_1_12rem] items-center gap-2 rounded-full bg-muted px-3">
        <Search aria-hidden className="size-4 shrink-0 text-muted-foreground"/>
        <input type="search" value={query} maxLength={120} onChange={e=>setQuery(e.target.value)}
          aria-label={t('workChat.findRoom')} placeholder={t('workChat.findRoom')} autoComplete="off"
          className="min-h-11 w-full min-w-0 bg-transparent text-base placeholder:text-muted-foreground"/>
      </label>
      <Button variant={unreadOnly?'default':'outline'} aria-pressed={unreadOnly}
        className="h-auto min-h-11 max-w-full whitespace-normal rounded-full" onClick={()=>setUnreadOnly(v=>!v)}>
        {t('workChat.onlyUnread')}
      </Button>
    </div>}
    {!!visible.length&&!filtered.length&&<div className="py-4 text-center text-sm text-muted-foreground">
      <p>{t('workChat.noMatch')}</p>
      <Button variant="link" className="h-auto min-h-11 whitespace-normal" onClick={resetFilters}>{t('workChat.reset')}</Button>
    </div>}
    <div data-work-inbox ref={list} className="divide-y">{filtered.map(r=>{
    const draft=drafts.current.get(r.key);
    return <button key={r.key} onClick={e=>open(r.key,e.currentTarget)}
    className="flex w-full items-center gap-3 py-3 text-left">
    <span className="grid size-11 shrink-0 place-items-center rounded-full bg-primary/15 font-semibold text-primary">{Array.from(label(r))[0]}</span>
    <span className="min-w-0 flex-1"><span className="flex flex-wrap items-baseline gap-x-2"><strong className="min-w-0 [overflow-wrap:anywhere]">{label(r)}</strong>
        {r.writable&&!draft?.state&&draft?.body.trim()&&<span className="text-xs font-medium text-primary">{t('workChat.draft')}</span>}
        {stamp(r.at)}
      </span>
      <span className="block truncate text-sm text-muted-foreground">{r.last??t('workChat.empty')}</span></span>
    {r.unread>0&&<span className="rounded-full bg-primary px-2 text-sm text-primary-foreground">{r.unread}</span>}
  </button>})}</div></>;
}

function Thread({taskDraft,club,clubName,channel,title,tick,drafts,back,denied,settled,positions}:{taskDraft:TaskDraftSlot;settled:()=>void;positions:Map<string,Position>;denied:()=>void;club:string;clubName?:string;channel:Room;title:string;tick:number;drafts:Map<string,Draft>;back:()=>void}){
  const {t,i18n}=useTranslation();
  const dateFormat=useMemo(()=>new Intl.DateTimeFormat(i18n?.resolvedLanguage,{dateStyle:'short',timeStyle:'short'}),[i18n?.resolvedLanguage]);
  const key=channel.key;
  const [messages,setMessages]=useState<Message[]>([]);
  // A thread can unmount on backgrounding while its send is still in flight.
  // The workspace owns the request and its state until the server settles it.
  const [boundary,setBoundary]=useState<number>();
  const jumpToBoundary=useRef(false);
  const [draft,setDraft]=useState(()=>drafts.get(key));
  useLayoutEffect(()=>{setDraft(drafts.get(key))},[drafts,key,tick]);
  const body=draft?.body??'';
  const sendStatusId=useId();
  const busy=draft?.state==='sending';
  const [failed,setFailed]=useState(false);
  const root=useThreadViewport(!failed);
  const [older,setOlder]=useState(false);
  const [more,setMore]=useState(false),[refresh,bump]=useState(0);
  const [source,setSource]=useState<number|undefined>(()=>taskDraft.draft?.origin?.room===key?taskDraft.draft.origin.seq:undefined);
  const incomingTime=useRef<HTMLTimeElement>(null),area=useRef<HTMLDivElement>(null);
  const mounted=useRef(false);
  const reading=useRef(false),pinned=useRef(true);
  const restore=useRef<Position|undefined>(positions.get(key));
  const pendingReads=useRef(new Set<number>());
  const seen=useRef(0),anchor=useRef<number|null>(null),epoch=useRef(0);
  const [paging,setPaging]=useState(false);
  const refreshQueued=useRef(false);
  const input=useRef<HTMLTextAreaElement>(null);
  const replies=FEATURES.workChatReplies;
  const findRows=useMemo(()=>messages.map(m=>({
    id:String(m.seq),content:m.body,reply_to_id:m.reply?String(m.reply.seq):null,reply_excerpt:m.reply?.body,
  })),[messages]);
  const historyPaging = {more:older,busy:paging,failed:false,load:() => loadOlder()};
  const reply=useThreadReply(findRows,input,area,!!draft?.state,draft?.replyTo?String(draft.replyTo):undefined,{
    enabled:replies,paging:historyPaging,
    onSelect:id=>{
      if(!channel.writable||drafts.get(key)?.state)return;
      const next={body,request:crypto.randomUUID(),replyTo:id?Number(id):undefined};
      drafts.set(key,next);setDraft(next);
    },
  });
  const waitingForSource=!!draft?.replyTo&&!messages.some(m=>m.seq===draft.replyTo);
  const earliest=messages[0]?.seq;
  const latest=messages.at(-1)?.seq;
  // The scroll position follows every message. Read receipts follow coworkers only.
  const incomingSeq=useMemo(()=>{
    for(let i=messages.length-1;i>=0;i--)if(!messages[i].mine)return messages[i].seq;
  },[messages]);
  const firstUnread=messages.at(-1)?.first_unread;
  const args={p_club:club,p_key:key};
  async function load(before?:number){
    if(reading.current){
      if(!before)refreshQueued.current=true;
      return;
    }
    reading.current=true;
    if(before)setPaging(true);
    const generation=++epoch.current;
    try{
      const readPage=async(cursor?:number)=>{
        const rows=z.array(message).max(60).parse(
          await call(replies?'work_page_v2':'work_page_v1',{...args,p_before:cursor??null})
        );
        if(rows.some((m,i)=>(m.reply&&m.reply.seq>=m.seq)||(i>0&&rows[i-1].seq>=m.seq)||(cursor!==undefined&&m.seq>=cursor))){
          throw new Error('work_page_cursor');
        }
        return rows;
      };
      const head=await readPage(before);
      if(epoch.current!==generation)return;
      const pages=[head];
      // Sequences are shared across rooms. Only a matching row proves overlap.
      // Preserve older messages under the reader while the new pages arrive.
      let part=head;
      const readingSeq=restore.current?.seq??(!pinned.current?latest:undefined);
      const taskSeq=messages.length?undefined:taskDraft.draft?.origin?.seq;
      const replySeq=messages.length?undefined:drafts.get(key)?.replyTo;
      // Pin one entry marker per visit. A receipt from another device may
      // change the next snapshot, but must not scroll the current reader.
      const opening=!before&&!messages.length&&!restore.current;
      const entry=opening?head[0]?.first_unread??undefined:undefined;
      const seek=before&&jumpToBoundary.current?boundary:entry;
      const target=[readingSeq,taskSeq,replySeq].reduce<number|undefined>((min,n)=>n?Math.min(n,min??n):min,undefined);
      while(part.length===60 && (
        (!before && target && part[0].seq>target) ||
        (seek && part[0].seq>seek && pages.length<3)
      )){
        part=await readPage(part[0].seq);
        if(epoch.current!==generation)return;
        pages.push(part);
      }
      const page=pages.reverse().flat();
      if(opening){
        setBoundary(entry);
        jumpToBoundary.current=!!entry;
      }
      setFailed(false);
      const draft=drafts.get(key);
      if(draft&&page.some(m=>m.mine&&m.request===draft.request)){
        drafts.delete(key);setDraft(undefined);
      }
      if(before){
        if(page.length&&area.current)anchor.current=area.current.scrollHeight-area.current.scrollTop;
        setMessages(old=>[...page,...old]);setOlder(part.length===60);
      }else{
        const overlap=messages.findIndex(m=>m.seq===page[0]?.seq);
        // An unchanged full page cannot undo a previous empty older-page result.
        if(overlap<0 || (overlap===0 && part.length<60))setOlder(part.length===60);
        setMessages(overlap>0?[...messages.slice(0,overlap),...page]:page);
      }
    }catch(cause){
      if(epoch.current===generation){
        if(cause instanceof DeniedWorkError){denied();return}
        refreshQueued.current=false;
        restore.current=positions.get(key);
        setMessages([]);setOlder(false);setFailed(true);if(!taskDraft.draft)setSource(undefined);
      }
    }finally{
      if(epoch.current===generation){
        reading.current=false;
        setPaging(false);
        if(refreshQueued.current){refreshQueued.current=false;bump(n=>n+1)}
      }
    }
  }
  // An inbox notification during an older-page fetch must not discard that page.
  // Thread is keyed by room, and Workspace by club and actor.
  useLayoutEffect(()=>{
    mounted.current=true;
    return ()=>{mounted.current=false;epoch.current++;reading.current=false};
  },[]);
  useEffect(()=>{void load()},[club,key,tick,refresh]);
  async function loadOlder(){
    if(older&&messages.length)await load(messages[0].seq);
  }
  const earlierUnread=!!(older&&boundary&&messages.length&&messages[0].seq>boundary);
  useLayoutEffect(()=>{
    const el=area.current;
    if(!el||!latest)return;
    const saved=restore.current;
    if(saved){
      restore.current=undefined;
      const row=el.querySelector<HTMLElement>(`[data-find-id="${saved.seq}"]`);
      if(row){
        el.scrollTop+=row.getBoundingClientRect().top-el.getBoundingClientRect().top-saved.offset;
        pinned.current=false;
        setMore(latest>saved.latest);
        return;
      }
      positions.delete(key);pinned.current=true;
    }
    if(jumpToBoundary.current&&boundary){
      jumpToBoundary.current=false;
      anchor.current=null;
      const row=el.querySelector<HTMLElement>('[data-unread-start]');
      if(row||earlierUnread){
        el.scrollTop=row?el.scrollTop+row.getBoundingClientRect().top-el.getBoundingClientRect().top:0;
        remember(el);
        return;
      }
    }
    if(anchor.current!==null){el.scrollTop=el.scrollHeight-anchor.current;anchor.current=null}
    else if(pinned.current)el.scrollTop=el.scrollHeight;
    else setMore(true);
  },[latest,earliest,boundary,earlierUnread]);
  useEffect(()=>{
    if(earlierUnread||!incomingTime.current||!incomingSeq||incomingSeq<=seen.current||typeof IntersectionObserver==='undefined')return;
    if(firstUnread===null)return;
    let active=true;
    const visible=new Set<number>();
    let timer:ReturnType<typeof setTimeout>|undefined;
    function acknowledge(value:number){
      if(!active||document.hidden||!navigator.onLine||seen.current>=value)return;
      for(const pending of pendingReads.current)if(pending>=value)return;
      pendingReads.current.add(value);
      void call('work_seen_v1',{...args,p_seq:value}).then(result=>{
        // A concurrent device may have advanced the cursor beyond this row.
        // Unconfirmed reads become eligible only on another visibility event.
        const cursor=seq.safeParse(result);
        if(cursor.success&&cursor.data>=value)seen.current=Math.max(seen.current,cursor.data);
      }).catch(cause=>{
        // A new tick can replace the observer while its receipt is in flight.
        // The keyed thread, not the observer, owns the authorization decision.
        if(mounted.current&&cause instanceof DeniedWorkError){denied();return}
      }).finally(()=>pendingReads.current.delete(value));
    }
    // Edge contact can be intersecting with zero readable pixels. Use the same
    // timestamp threshold as personal chat, including older servers.
    const threshold=0.5;
    const readable=(entry:IntersectionObserverEntry|undefined)=>
      entry?.isIntersecting===true && entry.intersectionRatio>=threshold;
    const observer=new IntersectionObserver(entries=>{
      if(!active)return;
      if(firstUnread===undefined){
        // Previous servers expose only the latest incoming receipt target.
        if(readable(entries.at(-1)))acknowledge(incomingSeq);
        return;
      }
      for(const entry of entries){
        const value=Number(entry.target.getAttribute('data-incoming'));
        if(!Number.isSafeInteger(value)||value<firstUnread||value>incomingSeq)continue;
        if(readable(entry))visible.add(value);
        else visible.delete(value);
      }
      clearTimeout(timer);
      if(visible.size)timer=setTimeout(()=>acknowledge(Math.max(...visible)),220);
    },{threshold});
    if(firstUnread===undefined)observer.observe(incomingTime.current);
    else area.current?.querySelectorAll('time[data-incoming]').forEach(el=>{
      if(Number(el.getAttribute('data-incoming'))>=firstUnread)observer.observe(el);
    });
    return ()=>{active=false;clearTimeout(timer);observer.disconnect()};
  },[incomingSeq,tick,earlierUnread,firstUnread,earliest]);
  function remember(el:HTMLDivElement){
    pinned.current=el.scrollHeight-el.scrollTop-el.clientHeight<30;
    if(pinned.current){positions.delete(key);setMore(false);return}
    if(!latest)return;
    // Track geometry only. The next mount must reload every message under current permissions.
    const top=el.getBoundingClientRect().top;
    // Only message rows are between the history control and the end sentinel.
    const rows=el.children;
    let lo=1,hi=rows.length-1;
    while(lo<hi){
      const mid=Math.floor((lo+hi)/2);
      if(rows[mid].getBoundingClientRect().bottom<=top)lo=mid+1;
      else hi=mid;
    }
    const row=rows[lo],id=row?.getAttribute('data-find-id');
    if(id)positions.set(key,{seq:Number(id),offset:row.getBoundingClientRect().top-top,latest:positions.get(key)?.latest??latest});
  }
  async function send(){
    const pending=drafts.get(key);
    if(!channel.writable||pending?.state==='sending'||!pending?.body.trim())return;
    if(pending.replyTo&&(!replies||!messages.some(m=>m.seq===pending.replyTo)))return;
    const inFlight:Draft={...pending,state:'sending'};
    drafts.set(key,inFlight);setDraft(inFlight);
    try{
      const command={...args,p_body:pending.body.trim(),p_request:pending.request};
      seq.parse(await (pending.replyTo
        ?call('work_reply_v1',{...command,p_source:pending.replyTo})
        :call('work_send_v1',command)));
      if(drafts.get(key)!==inFlight)return;
      drafts.delete(key);
      if(mounted.current)pinned.current=true;
    }catch(cause){
      // A page receipt, revoked membership or a new draft supersedes this request.
      if(drafts.get(key)!==inFlight)return;
      if(cause instanceof DeniedWorkError){
        denied();return;
      }
      drafts.set(key,{...pending,state:'unknown'});
    }
    settled();
  }
  return <div ref={root} data-work-thread className={threadFrame+" min-w-0 max-lg:!mt-0 lg:!h-[clamp(16rem,calc(100dvh-22rem),36rem)]"}>
    <div className={threadHeader+" relative min-w-0 lg:rounded-t-2xl"}>
      <Button variant="ghost" className="h-auto min-h-11 min-w-0 px-2 text-left" onClick={back}>
        <ChevronLeft className="size-5 shrink-0"/>
        <span className="min-w-0"><span className="block max-h-16 overflow-y-auto whitespace-normal [overflow-wrap:anywhere]">{title}</span>
          {clubName&&<span className="block max-h-20 overflow-y-auto whitespace-normal text-xs font-normal text-muted-foreground [overflow-wrap:anywhere]">{clubName}</span>}
        </span>
      </Button>
      {!failed&&<ThreadFind history={area} messages={findRows}
        paging={historyPaging}/>}
    </div>
    {failed?<Button variant="outline" onClick={()=>bump(n=>n+1)}>{t('clubTasks.retry')}</Button>:<>
      <div data-thread-history className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3 [overflow-anchor:none]" ref={area} onScroll={e=>remember(e.currentTarget)}>
        {older?<Button variant="ghost" className="h-auto min-h-11 max-w-full whitespace-normal" disabled={paging} onClick={()=>{
          if(reading.current)return;
          jumpToBoundary.current=earlierUnread;
          void loadOlder();
        }}>{t(earlierUnread?'workChat.earlierUnread':'bookingSupport.older')}</Button>
          :messages.length>0&&<p role="status" className="flex min-h-11 items-center justify-center text-center text-xs text-muted-foreground">{t('threadFind.end')}</p>}
        {messages.map((m,i)=><div data-find-id={m.seq} key={m.seq} className={'w-fit max-w-[87%] '+(m.mine?'ml-auto text-right':'')}>
          {!m.mine&&m.seq===boundary&&<div data-unread-start className="mb-3 flex items-center gap-2 py-2 text-xs font-semibold text-foreground">
            <span className="h-px w-6 shrink-0 bg-primary" aria-hidden/>
            {t('workChat.unreadStart')}
            <span className="h-px min-w-6 flex-1 bg-primary" aria-hidden/>
          </div>}
          {!m.mine&&<span className="block truncate px-1 text-xs text-muted-foreground">{m.name}</span>}
          {reply.quote(findRows[i])}
          <p data-find-text className={'whitespace-pre-wrap rounded-2xl px-3 py-2 text-left [overflow-wrap:anywhere] '+(m.mine?'bg-[#b81029] text-white rounded-br-sm':'bg-muted dark:bg-[#302527] rounded-bl-sm')}>{m.body}</p>
          <div className={replies&&channel.writable?'flex items-center '+(m.mine?'justify-end':''):'contents'}>
          <time data-incoming={m.mine?undefined:m.seq} ref={m.seq===incomingSeq?incomingTime:undefined} className="px-1 text-[10px] text-muted-foreground" dateTime={m.sent_at}>
            {Number.isFinite(Date.parse(m.sent_at))?dateFormat.format(new Date(m.sent_at)):''}
          </time>
          {channel.writable&&reply.action(findRows[i],m.mine)}
          {FEATURES.clubTasks&&channel.canAssign&&<Button size="sm" variant="ghost" aria-label={t('clubTasks.create')} onClick={()=>{delete taskDraft.draft;setSource(m.seq===source?undefined:m.seq)}}><ClipboardPlus className="size-4"/></Button>}
          </div>
        </div>)}
        <div className="h-px"/>
      </div>
      {more&&<Button variant="secondary" onClick={()=>{if(area.current)area.current.scrollTop=area.current.scrollHeight}}>{t('bookingSupport.more')}</Button>}
      {draft?.state&&<p id={sendStatusId} className="shrink-0 px-4 pt-2 text-sm text-foreground" role={busy?'status':'alert'}>
        {busy?t('workChat.sending'):t('workChat.retryHint')}
      </p>}
      {channel.writable&&reply.composer}
      {channel.writable&&<form className="flex shrink-0 items-end gap-2 p-2" onSubmit={e=>{e.preventDefault();void send()}}>
        <textarea ref={input} className={threadField} rows={1} maxLength={4000} disabled={busy}
          aria-label={t('workChat.write')} placeholder={t('workChat.write')} value={body}
          onChange={e=>{
            const next={body:e.target.value,request:crypto.randomUUID(),replyTo:draft?.replyTo};
            drafts.set(key,next);setDraft(next);
          }}/>
        <Button className={threadSend} disabled={!body.trim()||busy||waitingForSource} aria-label={t('workChat.send')}
          aria-describedby={draft?.state?sendStatusId:undefined} aria-busy={busy}>
          {busy?<Loader2 className="size-4 motion-safe:animate-spin"/>:
            draft?.state==='unknown'?<RotateCw className="size-4"/>:<Send className="size-4"/>}
        </Button>
      </form>}
      {source&&FEATURES.clubTasks&&channel.canAssign&&messages.some(m=>m.seq===source)&&<div className="max-h-[45%] shrink-0 overflow-y-auto overscroll-contain px-2 pb-2"><TaskWorkspace draftSlot={taskDraft} key={source} club={club} origin={{room:key,seq:source}}/></div>}
    </>}
  </div>;
}
