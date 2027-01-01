import {recipientLabels} from '@/lib/recipientLabels';
import {CalendarClock,Clock3,MessageSquare,Search} from 'lucide-react';
import {foldChatSearch} from '@/lib/chatSearch';
import {useInboxReadLane} from "@/hooks/useInboxReadLane";
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {z} from 'zod';
import {Button} from '@/components/ui/button';
import {supabase} from '@/integrations/supabase/client';

const id=z.string().uuid();
const clubs=z.array(z.object({id,name:z.string()}));
const board=z.object({club:id,owner:z.boolean(),people:z.array(z.object({
  id,user:id,name:z.string(),dept:z.string(),leads:z.array(z.string())
})),tasks:z.array(z.object({
  id,code:z.number(),description:z.string(),priority:z.string(),dept:z.string(),member:id,
  name:z.string().nullable(),due:z.string().nullable(),revision:z.number(),state:z.string(),
  mine:z.boolean(),manager:z.boolean(),history:z.array(z.object({action:z.string(),at:z.string(),actor:id,
    recipientName:z.string().nullish(),recipientMember:id.nullish(),evidence:z.string().nullable()}))
}))});
type Board=z.infer<typeof board>;
type Task=Board['tasks'][number];

// Use the directory from this same board response. Never infer a historical
// assignment from the current member, a name alone, or the actor of a transfer.
function withRecipientLabels(snapshot:Board):Board{
  const people=recipientLabels(snapshot.people);
  const directory=new Map(snapshot.people.map((person,index)=>[
    person.id,{person,label:people[index].name}
  ]));
  const tasks=snapshot.tasks.map(task=>{
    if(!task.manager)return task;
    function display(member:string|null|undefined,name:string|null|undefined){
      const row=member?directory.get(member):undefined;
      return row&&row.person.dept===task.dept&&row.person.name===name?row.label:name;
    }
    return {...task,name:display(task.member,task.name)??null,
      history:task.history.map(entry=>({...entry,
        recipientName:display(entry.recipientMember,entry.recipientName)
      }))};
  });
  return {...snapshot,people,tasks};
}

type Origin={room:string;seq:number};
type Command='club_task_create_v2'|'club_task_act_v2'|'club_task_lead_v1';
type Run=(name:Command,args:Record<string,unknown>,resetRecipient?:()=>void)=>Promise<boolean>;
class TemporaryTaskReadError extends Error {}
async function rpc(name:Command|'club_task_board_v1'|'club_task_clubs_v1',args:Record<string,unknown>={}){
  const client=supabase as unknown as {rpc:(n:string,a:Record<string,unknown>)=>PromiseLike<{data:unknown,error:unknown,status?:number}>};
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    const result=await Promise.race([
      client.rpc(name,args),
      new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(name==='club_task_board_v1'?new TemporaryTaskReadError():new Error('task_timeout')),12000)}),
    ]);
    if(result.error){
      const coded=typeof result.error==='object'&&'code' in result.error&&result.error.code;
      if(name==='club_task_board_v1'&&!coded&&[0,408,429,502,503,504].includes(result.status??-1)){
        throw new TemporaryTaskReadError();
      }
      throw result.error;
    }
    return result.data;
  }finally{clearTimeout(timer)}
}
const field='min-w-0 max-w-full rounded-lg bg-background p-2 border text-base';
function useLabels(){
  const {t}=useTranslation();
  return (key:string)=>t('clubTasks.'+key);
}
// This hook lives inside the inbox's keyed account/session boundary.
export function useTaskClubs(actor:string|null){
  // Only the first verified roster can auto-open a sole club. An empty
  // selection after losing access must survive the Work tab unmounting.
  const [selected,setClub]=useState<string>();
  const [list,setList]=useState<z.infer<typeof clubs>>([]);
  const [failed,setFailed]=useState(false);
  const {refresh}=useInboxReadLane(actor,
    async()=>clubs.parse(await rpc('club_task_clubs_v1')),
    rows=>{
      setClub(previous=>previous===undefined && rows.length===1
        ? rows[0].id : rows.find(c=>c.id===previous)?.id ?? '');
      setList(rows);setFailed(false);
    },
    ()=>{setClub('');setList([]);setFailed(true)});
  useEffect(()=>{
    if(!actor)return;
    const check=()=>{if(!document.hidden&&navigator.onLine)void refresh()};
    const timer=window.setInterval(check,30000);
    document.addEventListener('visibilitychange',check);
    window.addEventListener('online',check);
    return ()=>{
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange',check);
      window.removeEventListener('online',check);
    };
  },[actor,refresh]);
  return {list,failed,refresh,selected,setClub};
}

export type WorkRecipient = Pick<Board['people'][number], 'user' | 'name' | 'dept'>;

export function ClubTasks({list,selected,setClub,chat}:{selected?:string;setClub:(club:string)=>void;list:z.infer<typeof clubs>;chat?:(club:string,clubName:string,people:WorkRecipient[])=>React.ReactNode}){
  const label=useLabels();
  // Derive both the picker and chat header from the current authorized roster.
  const choices=recipientLabels(list);
  const active=choices.find(c=>c.id===selected);
  const club=active?.id??'';
  return <section aria-label={label('title')} className="space-y-3">
    {!club&&<p role="status" className="text-sm text-muted-foreground">{label('chooseClub')}</p>}
    <div className="flex flex-wrap gap-2">{choices.map(c=>choices.length===1&&club
      ?<h2 key={c.id} className="font-semibold [overflow-wrap:anywhere]">{c.name}</h2>
      :<Button key={c.id} className="h-auto min-h-11 max-w-full whitespace-normal [overflow-wrap:anywhere] aria-pressed:border-[#e6b773] aria-pressed:bg-[#841226] aria-pressed:text-white"
          aria-pressed={club===c.id} variant="outline" onClick={()=>setClub(c.id)}>{c.name}</Button>)}</div>
    {active&&<TaskWorkspace key={club} club={club}
      renderChat={people=>chat?.(active.id,active.name,people)}/>}
  </section>;
}

// The parent owns this slot across temporary disconnects. Never persist a
// submitted description or use the retry map to populate the form.
export type TaskDraftSlot={
  creates?:{room?:string;requests:Map<string,string>};
  draft?:{club:string;booking?:string;origin?:Origin;description:string;priority:string;due:string};
};
type WorkspaceProps={pendingDealer?:string;renderChat?:(people:WorkRecipient[])=>React.ReactNode;draftSlot?:TaskDraftSlot;club:string;booking?:string;bookingCode?:string;bookingSource?:{id:string;at:string};clearSource?:()=>void;origin?:Origin;composerRef?:React.RefCallback<HTMLDetailsElement>};
export function TaskWorkspace(props:WorkspaceProps){
  const scope=JSON.stringify([props.club,props.booking,props.origin?.room,props.origin?.seq,props.pendingDealer]);
  return <ScopedTasks key={scope} {...props}/>;
}

function ScopedTasks({pendingDealer,renderChat,club,booking,bookingCode,origin,composerRef,bookingSource,clearSource,draftSlot}:WorkspaceProps){
  const localDraft=useRef<TaskDraftSlot>({});
  const slot=draftSlot??localDraft.current;
  const label=useLabels();
  const [data,setData]=useState<Board>();
  const [error,setError]=useState<false|true|"offline">(false);
  const [status,setStatus]=useState('');
  const [busy,setBusy]=useState(false);
  const locked=useRef(false),epoch=useRef(0),live=useRef(false);
  // Keep local evidence while the board is hidden. The enclosing workspace
  // remounts on account, session, club or source changes.
  const notes=useRef(new Map<string,string>());
  const pending=useRef(new Map<string,string>());
  async function read(){
    if(document.hidden||!navigator.onLine)return;
    setError(false);
    const e=++epoch.current;
    try{
      const next=board.parse(await rpc('club_task_board_v1',{p_club:club}));
      if(next.club!==club)throw new Error('task_scope');
      if(!live.current||epoch.current!==e||document.hidden||!navigator.onLine)return;
      if(notes.current.size){
        const allowed=new Set(next.tasks.filter(t=>t.mine&&t.state==='working').map(taskKey));
        for(const key of notes.current.keys())if(!allowed.has(key))notes.current.delete(key);
      }
      if(!next.people.length){delete slot.draft;delete slot.creates}
      setData(withRecipientLabels(next));
      setError(false);
    }catch(cause){
      if(live.current&&epoch.current===e){
        // Always hide the board. Only transport failures may retain unsent
        // fields in memory until the next roster and task revision check.
        if(!(cause instanceof TemporaryTaskReadError)){
          notes.current.clear();delete slot.draft;delete slot.creates;
        }
        setData(undefined);
        setError(true);
      }
    }
  }
  useEffect(()=>{
    live.current=true;
    const refresh=()=>{
      if(document.hidden||!navigator.onLine){epoch.current++;setData(undefined);setError(navigator.onLine?false:"offline")}
      else if(!locked.current)void read();
    };
    refresh();
    const timer=window.setInterval(refresh,15000);
    document.addEventListener('visibilitychange',refresh);
    window.addEventListener('offline',refresh);window.addEventListener('online',refresh);
    return ()=>{live.current=false;epoch.current++;window.clearInterval(timer);document.removeEventListener('visibilitychange',refresh);
      window.removeEventListener('offline',refresh);window.removeEventListener('online',refresh)};
  },[club,booking]);
  const run:Run=async(name,args,resetRecipient)=>{
    if(locked.current||!live.current)return false;
    locked.current=true;epoch.current++;setBusy(true);setStatus('');
    const key=JSON.stringify([club,name,args]);
    let requests=pending.current;
    if(name==='club_task_create_v2'){
      slot.creates??={room:origin?.room,requests:new Map()};
      requests=slot.creates.requests;
    }
    try{
      const command:Record<string,unknown>={p_club:club,...args};
      if(name!=='club_task_lead_v1'){
        if(!requests.has(key))requests.set(key,crypto.randomUUID());
        command.p_request=requests.get(key);
      }
      const result=await rpc(name,command);
      if(name==='club_task_create_v2')id.parse(result);
      else if(result!==(name==='club_task_lead_v1'?true:Number(args.p_revision)+1))throw new Error('task_ack');
      if(live.current&&requests.get(key)===command.p_request)requests.delete(key);
      setStatus('saved');return true;
    }catch(cause){
      if(resetRecipient&&cause&&typeof cause==='object'&&'code' in cause&&cause.code==='40001'
          &&'message' in cause&&cause.message==='task_recipient_changed'){
        resetRecipient();
        setStatus('recipientChanged');
      }else setStatus('changed');
      return false;
    }
    finally{
      if(live.current&&!document.hidden&&navigator.onLine)await read();
      locked.current=false;setBusy(false);
    }
  };
  // Chat stays mounted while the board loads. Only the current board can
  // supply assignment labels, never an old roster or a second lookup.
  const controls=error==="offline" ? <p role="status" className="py-2 text-sm text-muted-foreground">{label("offline")}</p>
    : error ? <Button className="h-auto min-h-11 max-w-full whitespace-normal" variant="outline" onClick={()=>void read()}>
        <span className="min-w-0 [overflow-wrap:anywhere]">{label('title')} · <span>{label('retry')}</span></span>
      </Button>
    : !data||(booking||origin)&&!data.people.length ? null
    : <fieldset disabled={busy} className="min-w-0 space-y-3">
    {status&&<p role="status" className="text-sm">{label(status)}</p>}
    {data.people.length>0&&<CreateTask bookingCode={bookingCode} slot={slot} club={club} bookingSource={bookingSource} clearSource={clearSource} composerRef={composerRef} people={data.people} run={run} booking={booking} origin={origin}/>}
    {!booking&&!origin&&<>
      {data.owner&&<LeadSettings people={data.people} run={run}/>}
      {!data.tasks.length&&<p className="text-sm text-muted-foreground">{label('empty')}</p>}
      {data.tasks.length>0&&<TaskList pendingDealer={pendingDealer} notes={notes.current} tasks={data.tasks} people={data.people} run={run}/>}
    </>}
  </fieldset>;
  return <>{renderChat?.(data?.people??[])}{controls}</>;
}

type Controls={people:Board['people'];run:Run};
// Capture only the internal fields, never a guest message or attachment.
function readTaskDraft(form:HTMLFormElement){
  const fields=new FormData(form);
  const member=fields.get('member'),priority=fields.get('priority');
  const description=String(fields.get('description')??'').trim();
  const due=String(fields.get('due')??'');
  if(!description||typeof member!=='string'||typeof priority!=='string'||
     !['normal','high','urgent'].includes(priority)||(due&&!Number.isFinite(Date.parse(due))))return;
  return {member,description,priority,due:due?new Date(due).toISOString():null};
}

function deadline(value:string,language?:string){
  if(!Number.isFinite(Date.parse(value)))return '—';
  return new Date(value).toLocaleString(language,{
    weekday:'short',day:'numeric',month:'long',year:'numeric',
    hour:'2-digit',minute:'2-digit',timeZoneName:'shortOffset'
  });
}

function CreateTask({people,run,booking,bookingCode,origin,composerRef,bookingSource,clearSource,club,slot}:Controls&WorkspaceProps&{slot:TaskDraftSlot}){
  const formRef=useRef<HTMLFormElement>(null);
  const [due,setDue]=useState('');
  // Restore only unsent fields after the board has revalidated assignment rights.
  useLayoutEffect(()=>{
    const form=formRef.current,draft=slot.draft;
    if(!form||!draft)return;
    if(draft.club!==club||draft.booking!==booking||draft.origin?.room!==origin?.room||draft.origin?.seq!==origin?.seq){
      delete slot.draft;
      return;
    }
    for(const name of ['description','priority','due'] as const){
      const control=form.elements.namedItem(name);
      if(control instanceof HTMLTextAreaElement||control instanceof HTMLSelectElement||control instanceof HTMLInputElement)control.value=draft[name];
    }
    setDue(draft.due);
    const details=form.closest('details');
    if(details)details.open=true;
  },[slot,club,booking,origin?.room,origin?.seq]);
  const label=useLabels();
  const [selected,select]=useState<Board['people'][number]>();
  const [reviewed,setReviewed]=useState<ReturnType<typeof readTaskDraft>>();
  const {i18n,t}=useTranslation();
  // Only the local review depends on the chosen bubble. The command remains booking-scoped.
  const peer=origin?.room.startsWith('dm:') ? origin.room.slice(3) : undefined;
  const recipient=selected&&people.find(p=>p.id===selected.id&&p.user===selected.user&&p.dept===selected.dept&&p.name===selected.name);
  useLayoutEffect(()=>{setReviewed(undefined)},[bookingSource?.id,bookingCode,recipient?.name]);
  useLayoutEffect(()=>{
    if(selected&&!recipient){
      select(undefined);
      setReviewed(undefined);
    }
  },[recipient,selected]);
  return <details ref={composerRef} className="rounded-xl border px-3 py-1"><summary className="min-h-11 cursor-pointer py-3 font-medium">{label('create')}</summary>
    <form ref={formRef} className="mt-3 grid min-w-0 gap-2" onChange={e=>{
      const name=(e.target as HTMLInputElement).name;
      if(name==='review')return;
      setReviewed(undefined);
      if(name==='member')return;
      const fields=new FormData(e.currentTarget);
      const description=String(fields.get('description')??'');
      if(description.trim()){
        slot.draft={club,booking,origin,description,priority:String(fields.get('priority')),due:String(fields.get('due')??'')};
      }else delete slot.draft;
    }} onSubmit={async e=>{
      e.preventDefault();
      const form=e.currentTarget;
      const draft=readTaskDraft(form);
      if(!recipient||!draft||draft.member!==recipient.id||
         (booking&&(!reviewed||reviewed.description!==draft.description||
           reviewed.member!==draft.member||reviewed.priority!==draft.priority||reviewed.due!==draft.due))){
        setReviewed(undefined);
        return;
      }
      // An uncertain submission must never reappear as a new command.
      delete slot.draft;
      if(await run('club_task_create_v2',{
        p_member:recipient.id,p_user:recipient.user,p_dept:recipient.dept,p_description:draft.description,
        p_priority:draft.priority,p_key:origin?.room??null,p_seq:origin?.seq??null,
        p_booking:booking??null,p_reviewed:!!booking&&!!reviewed,p_due:draft.due
      },()=>{select(undefined);setReviewed(undefined)})){
        form.reset();
        setDue('');
        clearSource?.();
        select(undefined);
        setReviewed(undefined);
      }
    }}>
      {bookingSource&&Number.isFinite(Date.parse(bookingSource.at))&&
        <time className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-muted-foreground" dateTime={bookingSource.at}>
          <MessageSquare aria-hidden className="size-4"/>{t("workChat.title")} ·{" "}
          {new Date(bookingSource.at).toLocaleString(i18n?.language,{dateStyle:'short',timeStyle:'medium'})}
        </time>}
      <select name="member" required className={field+' text-ellipsis'} aria-label={label('recipient')} value={recipient?.id??''}
        onChange={e=>select(people.find(p=>p.id===e.target.value))}>
        <option value="">{label('recipient')}</option>
        {people.map(p=><option key={p.id} value={p.id}>
          {peer===p.user?t('workChat.peer')+' · ':''}{p.name} · {label(p.dept)}
        </option>)}
      </select>
      {recipient&&!reviewed&&<p className="text-sm [overflow-wrap:anywhere]" role="status">
        {label('recipient')} · <bdi>{recipient.name}</bdi> · {label(recipient.dept)}
        {peer===recipient.user&&<span className="block font-medium text-primary">{t('workChat.peer')}</span>}
      </p>}
      <textarea name="description" className={field} required maxLength={1000} placeholder={label('description')} aria-label={label('description')}/>
      <label className="grid min-w-0 gap-1 text-sm">{label('due')}
        <span className="grid min-w-0">
          <input type="datetime-local" name="due" aria-label={label('due')} lang={i18n?.language}
            className={field+' peer col-start-1 row-start-1 min-h-11 w-full'} onChange={e=>setDue(e.currentTarget.value)}/>
          <span className={'pointer-events-none relative col-start-1 row-start-1 m-px flex items-center gap-2 rounded-lg bg-background p-2 peer-invalid:hidden '+
            (due?'peer-focus:invisible':'text-muted-foreground peer-focus:hidden')}>
            <CalendarClock aria-hidden="true" className="size-4 shrink-0"/>
            {due&&Number.isFinite(Date.parse(due))?<time dateTime={new Date(due).toISOString()}
              aria-live="polite" className="[overflow-wrap:anywhere]">{deadline(due,i18n?.language)}</time>
              :<span aria-hidden="true">{label('pickDue')}</span>}
          </span>
        </span>
      </label>
      <select name="priority" className={field} aria-label={label('priority')}>{['normal','high','urgent'].map(p=><option key={p} value={p}>{label(p)}</option>)}</select>
      {booking&&<label className="flex items-start gap-2 text-sm"><input type="checkbox" name="review" className="mt-1 size-5 shrink-0 accent-primary" checked={!!reviewed&&!!recipient} disabled={!recipient}
        onChange={e=>{
          const form=e.currentTarget.form;
          if(!form||!e.currentTarget.checked){setReviewed(undefined);return}
          const draft=readTaskDraft(form);
          if(!draft)form.querySelector('textarea')?.focus();
          setReviewed(draft);
        }} required/>{label('review')}</label>}
      {booking&&reviewed&&recipient&&<section aria-label={label('reviewSummary')}
        className="min-w-0 space-y-1 rounded-lg border bg-muted/50 p-3 text-sm [overflow-wrap:anywhere]">
        {bookingCode&&<p className="text-xs text-muted-foreground">{t('bookingSupport.title')} · <bdi className="font-mono">{bookingCode}</bdi></p>}
        <h4 className="font-semibold">{label('reviewSummary')}</h4>
        <p>{recipient.name} · {label(recipient.dept)}</p>
        <p className="whitespace-pre-wrap">{reviewed.description}</p>
        <p className="text-muted-foreground">{label('priority')} · {label(reviewed.priority)}</p>
        {reviewed.due&&<p>{label('due')} · <time dateTime={reviewed.due}>{deadline(reviewed.due,i18n?.language)}</time></p>}
      </section>}
      <Button type="submit" className="h-auto min-h-11 whitespace-normal" disabled={!recipient||!!booking&&!reviewed}>{label('assign')}</Button>
    </form>
  </details>;
}
function LeadSettings({people,run}:Controls){
  const label=useLabels();
  const [dept,setDept]=useState('');
  const [query,setQuery]=useState('');
  const [review,setReview]=useState<Board['people'][number]>();
  // A department can lose its last employee while an existing lead still holds a grant.
  const staffed=new Set(people.map(p=>p.dept));
  const departments=new Set([...staffed,...people.flatMap(p=>p.leads)]);
  const selected=departments.has(dept)?dept:'';
  const enabled=staffed.has(selected);
  const needle=foldChatSearch(query.trim());
  const candidates=people.filter(p=>(enabled||p.leads.includes(selected))
    && (!needle||foldChatSearch(p.name).includes(needle)));
  const current=review&&candidates.find(p=>p.id===review.id&&p.user===review.user
    &&p.dept===review.dept&&p.name===review.name&&p.leads.includes(selected)===review.leads.includes(selected));
  useLayoutEffect(()=>{
    if(review&&!current)setReview(undefined);
    if(dept&&!selected)setDept('');
  },[review,current,dept,selected]);
  return <details className="min-w-0 rounded-xl border px-3 py-1 [overflow-wrap:anywhere]" onToggle={e=>{
    if(!e.currentTarget.open){setReview(undefined);setQuery('')}
  }}>
    <summary className="min-h-11 cursor-pointer py-3 font-medium">{label('leaders')}</summary>
    <p className="mb-3 text-sm text-muted-foreground">{label('leadHint')}</p>
    <select aria-label={label('department')} className={field+' min-h-11 w-full'} value={selected}
      onChange={e=>{setDept(e.target.value);setReview(undefined);setQuery('')}}>
      <option value="">{label('department')}</option>
      {Array.from(departments).map(d=><option key={d} value={d}>{label(d)}</option>)}
    </select>
    {selected&&<div className="mt-2 space-y-2 pb-2">
      {!enabled&&<p className="text-sm text-muted-foreground">{label('emptyDepartment')}</p>}
      <input type="search" className={field+' min-h-11 w-full'} value={query}
        aria-label={label('findMember')} placeholder={label('findMember')}
        onChange={e=>{setQuery(e.target.value);setReview(undefined)}}/>
      {!candidates.length&&<p role="status" className="text-sm text-muted-foreground">{label('noMember')}</p>}
      {candidates.map(p=>{
        const granted=p.leads.includes(selected);
        const action=label(granted?'revoke':'grant');
        return <div key={p.id} className="border-t pt-2 [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1 basis-28">
              <bdi className="font-medium">{p.name}</bdi>
              <p className="text-sm text-muted-foreground">{label(p.dept)}</p>
            </div>
            {current!==p&&<Button type="button" variant="outline"
              aria-label={action+' · '+p.name+' · '+label(selected)}
              className="h-auto min-h-11 max-w-full whitespace-normal"
              onClick={()=>setReview(p)}>{action}</Button>}
          </div>
          {current===p&&<div className="mt-2 space-y-2 rounded-lg bg-primary/5 p-3">
            <p role="status" className="text-sm">{label('leadScope')} · <strong>{label(selected)}</strong></p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal"
                onClick={()=>setReview(undefined)}>{label('cancelReview')}</Button>
              <Button type="button" variant={granted?'destructive':'default'}
                className="h-auto min-h-11 max-w-full whitespace-normal"
                onClick={()=>{
                  setReview(undefined);
                  void run('club_task_lead_v1',{p_member:p.id,p_user:p.user,p_dept:selected,p_enabled:!granted});
                }}>{label(granted?'confirmRevoke':'confirmGrant')}</Button>
            </div>
          </div>}
        </div>;
      })}
    </div>}
  </details>;
}
function taskCode(task:Task){return 'TASK-'+String(task.code).padStart(6,'0')}
function taskKey(task:Task){
  return JSON.stringify([task.id,task.revision,task.member,task.dept,task.mine,task.state]);
}
// The board joins on member, account, club and department. A relinked
// staff ID alone must never imply the replacement has accepted this task.
function needsHandoff(task:Task){
  return task.manager&&!task.mine&&task.name===null&&['assigned','accepted','working','help'].includes(task.state);
}
function TaskList({pendingDealer,tasks,people,run,notes}:Controls&{pendingDealer?:string;tasks:Task[];notes:Map<string,string>}){
  const label=useLabels();
  const [query,setQuery]=useState('');
  const [filter,choose]=useState(pendingDealer?'pendingDealer':'openTasks');
  const now=Date.now(); // Display only. The board refreshes every 15 seconds.
  const overdue=(task:Task)=>!!task.due&&Date.parse(task.due)<now&&['assigned','accepted','working','help'].includes(task.state);
  const match=foldChatSearch(query.trim());
  const found=match?tasks.filter(task=>foldChatSearch([
    taskCode(task),task.name,task.description,label(task.dept)
  ].join(' ')).includes(match)):tasks;
  const open=found.filter(task=>task.state!=='closed');
  const groups:Record<string,Task[]>={
    ...(pendingDealer?{pendingDealer:open.filter(task=>task.state==='assigned'&&task.mine&&
      task.dept==='dealer'&&task.member===pendingDealer)}:{}),
    openTasks:open,
    myTasks:open.filter(task=>task.mine),
    overdue:open.filter(overdue),
    help:open.filter(task=>task.state==='help'),
    ...(tasks.some(needsHandoff)?{reassign:open.filter(needsHandoff)}:{}),
    ...(tasks.some(task=>task.manager)?{toReview:open.filter(task=>task.manager&&['finished','verified'].includes(task.state))}:{}),
    closed:found.filter(task=>task.state==='closed')
  };
  const active=groups[filter]?filter:'openTasks';
  return <section className="min-w-0 space-y-3" aria-label={label('title')}>
    <label className="flex min-h-11 items-center gap-2 rounded-xl border bg-background px-3 focus-within:ring-2 focus-within:ring-primary">
      <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden/>
      <input type="search" className="min-w-0 flex-1 bg-transparent text-base outline-none" autoComplete="off"
        aria-label={label('findTask')} placeholder={label('findTask')} value={query} onChange={e=>setQuery(e.target.value)}/>
    </label>
    <div className="flex flex-wrap gap-1.5">
      {Object.entries(groups).map(([key,rows])=><button type="button" key={key} aria-pressed={active===key}
        className="flex min-h-11 max-w-full items-center gap-2 rounded-xl border px-2.5 text-sm font-medium hover:bg-muted aria-pressed:border-primary aria-pressed:bg-[#841226] aria-pressed:text-white"
        onClick={()=>choose(key)}>{label(key)} <span className="tabular-nums">{rows.length}</span></button>)}
    </div>
    {!groups[active].length&&<p role="status" className="py-3 text-sm text-muted-foreground">{label('noMatch')}</p>}
    {groups[active].map(task=><TaskRow key={taskKey(task)} task={task} people={people} run={run}
      late={overdue(task)} notes={notes}/>)}
  </section>;
}
function TaskRow({people,run,task,late,notes}:Controls&{task:Task;late:boolean;notes:Map<string,string>}){
  const {i18n}=useTranslation();
  const format=(value:string)=>Number.isFinite(Date.parse(value))?
    new Date(value).toLocaleString(i18n?.resolvedLanguage,{dateStyle:'short',timeStyle:'short'}):'—';
  const proof=task.history.at(-1)?.evidence;
  const actorNames=new Map<string,string|null>();
  for(const person of people){
    if(person.dept===task.dept)actorNames.set(person.user,actorNames.has(person.user)?null:person.name);
  }
  const label=useLabels();
  const [chosen,choose]=useState<Board['people'][number]>();
  const [evidence,setEvidence]=useState(()=>notes.get(taskKey(task))??'');
  const [restored,setRestored]=useState(!!evidence);
  const actions:Record<string,string[]>={assigned:['accept'],accepted:['start'],working:['help','finish'],help:['resume']};
  const next=[...(task.mine?actions[task.state]??[]:[]),...(task.manager&&task.state==='finished'?['verify']:task.manager&&task.state==='verified'?['close']:[])];
  const handoff=needsHandoff(task);
  const targets=people.filter(p=>p.dept===task.dept&&(p.id!==task.member||handoff));
  const recipient=chosen&&targets.find(p=>p.id===chosen.id&&p.user===chosen.user&&p.dept===chosen.dept&&p.name===chosen.name);
  useLayoutEffect(()=>{if(chosen&&!recipient)choose(undefined)},[chosen,recipient]);
  const act=(action:string)=>{
    const to=action==='transfer'?recipient:undefined;
    if(action==='transfer'&&!to)return;
    return run('club_task_act_v2',{
      p_task:task.id,p_revision:task.revision,p_action:action,p_member:to?.id??null,
      p_user:to?.user??null,p_dept:to?.dept??null,p_evidence:action==='finish'?evidence.trim()||null:null
    },to?()=>choose(undefined):undefined);
  };
  return <article className="space-y-2 border-t py-3 [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
      <span className="font-medium tabular-nums text-muted-foreground">{taskCode(task)} · {label(task.dept)}</span>
      <span className={task.priority==='urgent'?'font-bold text-red-700 dark:text-red-300':'font-semibold text-primary'}>{label(task.priority)}</span>
    </div>
    <h3 className="whitespace-pre-wrap font-semibold">{task.description}</h3>
    <p className="text-sm">{task.name?task.name+' · ':''}{label(task.state)}</p>
    {handoff&&<p className="rounded-lg border border-primary/40 bg-primary/5 p-2 text-sm font-medium">
      {label(targets.length?'chooseReplacement':'noReplacement')}
    </p>}
    {task.due&&<time dateTime={task.due} className={'flex items-center gap-1.5 text-sm '+(late?'font-medium text-red-700 dark:text-red-300':'text-muted-foreground')}>
      <Clock3 aria-hidden className="size-4 shrink-0"/>{label(late?'overdue':'due')} · {deadline(task.due,i18n?.language)}
    </time>}
    {task.state==='finished'&&proof&&<p className="rounded-lg bg-muted p-2 text-sm">{label('evidence')} · {proof}</p>}
    {next.includes('finish')&&<label className="grid min-w-0 gap-1 text-sm">
      {label('evidence')}
      <input className={field+' min-h-11 w-full'} maxLength={500} value={evidence}
        aria-label={label('evidence')} onChange={e=>{
          const text=e.target.value;
          setEvidence(text);
          setRestored(false);
          if(text)notes.set(taskKey(task),text);
          else notes.delete(taskKey(task));
        }}/>
      {restored&&<span role="status" className="text-xs text-muted-foreground">{label('draftRestored')}</span>}
    </label>}
    <div className="flex flex-wrap gap-2">{next.map(action=><Button key={action} className="h-auto min-h-11 max-w-full whitespace-normal" variant={action==='help'?'outline':'default'} onClick={()=>void act(action)}>{label(action)}</Button>)}
      {task.manager&&actions[task.state]&&targets.length>0&&<>
        <select className={field+' text-ellipsis min-h-11'} aria-label={label('transfer')} value={recipient?.id??''} onChange={e=>choose(targets.find(p=>p.id===e.target.value))}>
          <option value="">{label('transfer')}</option>{targets.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        {recipient&&<p role="status" className="basis-full text-sm [overflow-wrap:anywhere]">
          {label('recipient')} · <bdi>{recipient.name}</bdi> · {label(recipient.dept)}
        </p>}
        {recipient&&<Button variant="outline" onClick={()=>void act('transfer')}>{label('transfer')}</Button>}
      </>}
    </div>
    <details className="text-sm"><summary className="min-h-11 cursor-pointer py-3 text-muted-foreground">{label('history')}</summary>
      <ol className="ml-1 space-y-3 border-l border-primary/40 pl-4">
        {task.history.map((h,i)=><li key={i} className="relative">
          <span aria-hidden className="absolute -left-[21px] top-1.5 size-2 rounded-full bg-primary"/>
          <p className="font-medium">{label(h.action)}{actorNames.get(h.actor)&&<> · <bdi>{actorNames.get(h.actor)}</bdi></>}</p>
          {task.manager&&h.recipientName!==undefined&&(
            <p className="text-muted-foreground">{label('recipient')} · <bdi className="text-foreground">{h.recipientName||'—'}</bdi></p>
          )}
          <time dateTime={h.at} className="text-xs text-muted-foreground">{format(h.at)}</time>
          {h.evidence&&<p>{label('evidence')} · {h.evidence}</p>}
        </li>)}
      </ol>
    </details>
  </article>;
}
