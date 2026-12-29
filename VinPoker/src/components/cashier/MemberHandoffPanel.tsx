import {useEffect,useMemo,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useAuth} from '@/hooks/useAuth';
import {supabase} from '@/integrations/supabase/client';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Textarea} from '@/components/ui/textarea';
import {Badge} from '@/components/ui/badge';

type Props={clubId:string;onUnavailable?:()=>void}&({memberId:string;buyinIntentId?:never}|{memberId?:never;buyinIntentId:string});
const endpoints={
 member:{create:'create_member_handoff_v1',transition:'transition_member_handoff_v1',list:'list_member_handoffs_v1',get:'get_member_handoff_request_v1'},
 registration:{create:'create_registration_handoff_v1',transition:'transition_registration_handoff_v1',list:'list_registration_handoffs_v1',get:'get_registration_handoff_request_v1'},
}as const;
type Subject={id:string;registration:boolean;field:'member_id'|'buyin_intent_id';parameter:'p_member_id'|'p_buyin_intent_id'};
type Task={id:string;club_id:string;member_id:string|null;buyin_intent_id?:string|null;created_by:string;note:string;priority:'normal'|'urgent';target_shift:string;status:'open'|'in_progress'|'done';assigned_to:string|null;assignee_name?:string|null;revision:number;history?:{id:string;actor_id:string;actor_name?:string|null;action:string;revision:number;created_at:string}[]};
type Intent={actor:string;club:string;member?:string;buyinIntent?:string;name:(typeof endpoints)[keyof typeof endpoints]['create'|'transition'];args:Record<string,unknown>};
type Cursor={club_id:string;member_id?:string;buyin_intent_id?:string;version:string;offset:number};
function isTask(v:unknown,club:string,subject:Subject):v is Task{
 const t=v as Task;return !!t&&typeof t.id==='string'&&t.club_id===club&&t[subject.field]===subject.id
  &&(subject.registration?t.member_id===null:t.buyin_intent_id==null)&&typeof t.created_by==='string'
  &&typeof t.note==='string'&&typeof t.target_shift==='string'&&['normal','urgent'].includes(t.priority)
  &&['open','in_progress','done'].includes(t.status)&&Number.isSafeInteger(t.revision)&&t.revision>0
  &&(t.status==='open'?t.assigned_to===null:typeof t.assigned_to==='string')
  &&(t.history===undefined||Array.isArray(t.history)&&t.history.every(e=>typeof e.id==='string'&&typeof e.actor_id==='string'&&typeof e.action==='string'&&typeof e.created_at==='string'));
}
export default function MemberHandoffPanel(props:Props){
 const {user,session,loading}=useAuth();
 const context=useMemo(()=>({key:crypto.randomUUID(),actor:user?.id,token:session?.access_token,loading}),[user?.id,session?.access_token,loading,props.clubId,props.memberId,props.buyinIntentId]);
 if(loading||!context.actor||!context.token)return null;
 return <Handoff key={context.key} {...props} actor={context.actor} token={context.token}/>;
}
function Handoff({clubId,memberId,buyinIntentId,onUnavailable,actor,token}:Props&{actor:string;token:string}){
 const subject:Subject=buyinIntentId!==undefined?{id:buyinIntentId,registration:true,field:'buyin_intent_id',parameter:'p_buyin_intent_id'}
  :{id:memberId,registration:false,field:'member_id',parameter:'p_member_id'};
 const api=endpoints[subject.registration?'registration':'member'];
 const {t}=useTranslation();const tr=(k:string)=>t('memberHandoff.'+k);
 const [open,setOpen]=useState(false),[rows,setRows]=useState<Task[]|null>(null),[more,setMore]=useState(false);
 const [cursor,setCursor]=useState<Cursor|null>(null),[pageLoading,setPageLoading]=useState(false);
 const [note,setNote]=useState(''),[shift,setShift]=useState(''),[priority,setPriority]=useState<'normal'|'urgent'>('normal');
 const [pending,setPending]=useState<Intent|null>(null),[error,setError]=useState<string|null>(null),[busy,setBusy]=useState(false),[storageBad,setStorageBad]=useState(false);
 const mounted=useRef(true),writing=useRef(false),generation=useRef(0),pagesBusy=useRef(false);
 const storageKey=JSON.stringify([subject.registration?'vinpoker-registration-handoff-v1':'vinpoker-member-handoff-v1',actor,clubId,subject.id]);
 const parseIntent=(raw:string):Intent=>{
  const i=JSON.parse(raw) as Intent;
   if(i.actor!==actor||i.club!==clubId||(subject.registration?i.buyinIntent!==subject.id||i.member!==undefined:i.member!==subject.id||i.buyinIntent!==undefined)
    ||!([api.create,api.transition]as readonly string[]).includes(i.name)
    ||i.args?.p_club_id!==clubId||i.args?.[subject.parameter]!==subject.id||typeof i.args?.p_request_id!=='string')throw Error('invalid stored intent');
  return i;
 };
 // Preserve an old per-tab journal during this unpromoted feature's upgrade.
 // New intents are durable across tab closure and coordinated by the same lock.
 const readStored=()=>{const raw=localStorage.getItem(storageKey)??sessionStorage.getItem(storageKey);return raw?parseIntent(raw):null;};
 const syncStored=()=>{try{setPending(readStored());}catch{setStorageBad(true);setError('storageError');}};
 const clearStored=(intent:Intent)=>{
  for(const storage of [localStorage,sessionStorage]){const raw=storage.getItem(storageKey);if(raw&&JSON.stringify(parseIntent(raw))===JSON.stringify(intent))storage.removeItem(storageKey);}
  setPending(readStored());
 };
 useEffect(()=>{
  mounted.current=true;syncStored();
  const changed=(event:StorageEvent)=>{if(event.storageArea===localStorage&&(event.key===storageKey||event.key===null))syncStored();};
  const focus=()=>syncStored();window.addEventListener('storage',changed);window.addEventListener('focus',focus);
  return()=>{mounted.current=false;window.removeEventListener('storage',changed);window.removeEventListener('focus',focus);};
 },[storageKey,actor,clubId,subject.id]);
 const call=async(name:string,args:Record<string,unknown>)=>{
  const controller=new AbortController();const timeout=window.setTimeout(()=>controller.abort(),15000);
  try{const response=await supabase.rpc(name as never,args as never).setHeader('Authorization','Bearer '+token).abortSignal(controller.signal);
   if(response.error)throw response.error;return response.data as unknown;
  }finally{window.clearTimeout(timeout);}
 };
 const refresh=async(append=false)=>{
  if(pagesBusy.current||append&&(!cursor||!rows))return;
  pagesBusy.current=true;setPageLoading(true);const seq=++generation.current;
  const requested=append?cursor:null,previous=append?rows:[];
  if(!append){setRows(null);setMore(false);setCursor(null);}
  try{const data=await call(api.list,{p_club_id:clubId,[subject.parameter]:subject.id,...(requested?{p_cursor:requested}:{})}) as {club_id:string;member_id?:string;buyin_intent_id?:string;tasks:unknown[];has_more:boolean;version:string;next_cursor:Cursor|null};
   if(!mounted.current||seq!==generation.current)return;
   if(data?.club_id!==clubId||data[subject.field]!==subject.id||!Array.isArray(data.tasks)||typeof data.has_more!=='boolean'
    ||!data.tasks.every(row=>isTask(row,clubId,subject))||data.tasks.length>100||typeof data.version!=='string'||!/^[a-f0-9]{32}$/.test(data.version)
    ||requested&&(data.version!==requested.version||previous.length!==requested.offset))throw Error('page scope/version mismatch');
   const joined=[...previous,...data.tasks as Task[]];
   if(new Set(joined.map(row=>row.id)).size!==joined.length)throw Error('duplicate page');
   if(data.has_more){const next=data.next_cursor;
    if(data.tasks.length!==100||!next||next.club_id!==clubId||next[subject.field]!==subject.id||next.version!==data.version||next.offset!==joined.length)throw Error('invalid next page');
   }else if(data.next_cursor!==null)throw Error('unexpected next page');
   setRows(joined);setMore(data.has_more);setCursor(data.next_cursor);
  }catch(cause){if(mounted.current&&seq===generation.current){setRows(null);setMore(false);setCursor(null);setError((cause as {code?:string})?.code==='PT409'?'conflict':'unavailable');
   if(['42501','PGRST301'].includes((cause as {code?:string})?.code??''))onUnavailable?.();}}
  finally{pagesBusy.current=false;if(mounted.current&&seq===generation.current)setPageLoading(false);}
 };
 const validateReceipt=(receipt:unknown,intent:Intent)=>{
  if(!isTask(receipt,clubId,subject))throw Error('receipt unavailable');
  if(intent.name===api.create){
   if(receipt.created_by!==actor||receipt.note!==intent.args.p_note||receipt.target_shift!==intent.args.p_target_shift||receipt.priority!==intent.args.p_priority)throw Error('receipt intent mismatch');
  }else if(receipt.id!==intent.args.p_task_id||receipt.revision!==Number(intent.args.p_expected_revision)+1
   ||receipt.status!==({claim:'in_progress',release:'open',complete:'done'}[String(intent.args.p_action)]))throw Error('transition receipt mismatch');
 };
 const execute=async(intent:Intent,readOnly=false)=>{
  if(writing.current||pagesBusy.current||storageBad)return;writing.current=true;setBusy(true);setError(null);
  try{
   if(!navigator.locks?.request){setStorageBad(true);setError('storageError');return;}
   await navigator.locks.request(storageKey,{ifAvailable:true},async lock=>{
   if(!mounted.current)return;
   if(!lock){syncStored();setError('pending');return;}
   const stored=readStored();
   if(stored&&JSON.stringify(stored)!==JSON.stringify(intent)){setPending(stored);setError('pending');return;}
   const raw=JSON.stringify(intent);localStorage.setItem(storageKey,raw);if(localStorage.getItem(storageKey)!==raw)throw Error('storage verification');
   setPending(intent);
   try{
   const receipt=await call(readOnly?api.get:intent.name,readOnly?{p_club_id:clubId,[subject.parameter]:subject.id,p_request_id:intent.args.p_request_id}:intent.args);
   if(!mounted.current)return;
   if(receipt===null){setError('unknown');return;}
   validateReceipt(receipt,intent);clearStored(intent);setNote('');setShift('');await refresh();
  }catch(cause){if(mounted.current){
   const code=(cause as {code?:string})?.code;
   if(code==='PT409'){
    try{clearStored(intent);await refresh();if(mounted.current)setError('conflict');}
    catch{setError('unknown');}
   }else{if(code==='42501'||code==='PGRST301'){setRows(null);onUnavailable?.();}setError('unknown');}
  }}
   });
  }catch{if(mounted.current){setStorageBad(true);setError('storageError');}}
  finally{writing.current=false;if(mounted.current)setBusy(false);}
 };
 const create=()=>{
  if(rows===null||!note.trim()||!shift.trim()||pending||busy||storageBad)return;
  const intent:Intent={actor,club:clubId,...(subject.registration?{buyinIntent:subject.id}:{member:subject.id}),name:api.create,args:{p_club_id:clubId,[subject.parameter]:subject.id,p_request_id:crypto.randomUUID(),p_note:note.trim(),p_priority:priority,p_target_shift:shift.trim()}};
  void execute(intent);
 };
 const change=(task:Task,action:'claim'|'release'|'complete')=>void execute({actor,club:clubId,...(subject.registration?{buyinIntent:subject.id}:{member:subject.id}),name:api.transition,args:{p_club_id:clubId,[subject.parameter]:subject.id,p_task_id:task.id,p_request_id:crypto.randomUUID(),p_expected_revision:task.revision,p_action:action}});
 return <section className="border-t pt-2 space-y-3">
  <Button type="button" variant="outline" size="sm" aria-expanded={open} onClick={()=>{setOpen(v=>!v);if(!open)void refresh();}}>{tr(subject.registration?'registrationTitle':'title')}</Button>
  {open&&<div className="space-y-3">
   <p className="text-xs text-muted-foreground">{tr(subject.registration?'registrationScope':'scope')}</p>
   {error&&<p role="alert" className="text-sm text-destructive">{tr(error)}</p>}
   {pending&&<div className="rounded border p-2 space-y-2"><p className="text-sm">{tr('pending')}</p><div className="flex flex-wrap gap-2">
    <Button size="sm" variant="outline" disabled={busy} onClick={()=>void execute(pending,true)}>{tr('recover')}</Button>
    <Button size="sm" variant="outline" disabled={busy} onClick={()=>void execute(pending)}>{tr('retry')}</Button>
   </div></div>}
   <Button type="button" size="sm" variant="ghost" disabled={busy||pageLoading} onClick={()=>{setError(null);void refresh();}}>{tr('refresh')}</Button>
   {rows===null&&!error&&<p role="status">{tr('loading')}</p>}
   {rows?.length===0&&<p className="text-sm text-muted-foreground">{tr('empty')}</p>}
   {more&&<p role="status" className="text-sm text-warning">{tr('more')}</p>}
   {rows&&<ul className="space-y-2">{rows.map(task=><li key={task.id} className="rounded border p-3 space-y-2">
    <div className="flex flex-wrap gap-2"><Badge variant={task.priority==='urgent'?'destructive':'outline'}>{tr(task.priority)}</Badge><Badge variant="outline">{tr(task.status)}</Badge></div>
    <p className="text-sm whitespace-pre-wrap break-words">{task.note}</p><p className="text-xs text-muted-foreground">{tr('shift')}: {task.target_shift}</p>
    {task.assigned_to&&<p className="text-xs break-words">{tr('assignee')}: {task.assigned_to===actor?tr('you'):task.assignee_name||tr('staff')}</p>}
    <div className="flex flex-wrap gap-2">
     {task.status==='open'&&<Button size="sm" disabled={busy||pageLoading||!!pending||storageBad} onClick={()=>change(task,'claim')}>{tr('claim')}</Button>}
     {task.status==='in_progress'&&task.assigned_to===actor&&<><Button size="sm" disabled={busy||pageLoading||!!pending||storageBad} onClick={()=>change(task,'complete')}>{tr('complete')}</Button><Button size="sm" variant="outline" disabled={busy||pageLoading||!!pending||storageBad} onClick={()=>change(task,'release')}>{tr('release')}</Button></>}
    </div>
    {task.history&&<details><summary className="text-xs cursor-pointer">{tr('history')}</summary><ol className="text-xs space-y-1 mt-2">{task.history.map(event=><li key={event.id} className="break-words">{tr(event.action)} · {event.created_at} · {event.actor_id===actor?tr('you'):event.actor_name||tr('staff')}</li>)}</ol></details>}
   </li>)}</ul>}
   {more&&<Button type="button" variant="outline" size="sm" disabled={busy||pageLoading} onClick={()=>void refresh(true)}>{tr('loadMore')}</Button>}
   <form className="space-y-2" onSubmit={e=>{e.preventDefault();create();}}>
    <label className="block text-sm">{tr('note')}<Textarea value={note} onChange={e=>setNote(e.target.value)} maxLength={2000} required disabled={busy||!!pending||storageBad}/></label>
    <label className="block text-sm">{tr('shift')}<Input value={shift} onChange={e=>setShift(e.target.value)} maxLength={120} required disabled={busy||!!pending||storageBad}/></label>
    <label className="block text-sm">{tr('priority')}<select className="block w-full rounded border border-input bg-background p-2 mt-1" value={priority} onChange={e=>setPriority(e.target.value as 'normal'|'urgent')} disabled={busy||!!pending||storageBad}><option value="normal">{tr('normal')}</option><option value="urgent">{tr('urgent')}</option></select></label>
    <Button type="submit" size="sm" disabled={rows===null||busy||pageLoading||!!pending||storageBad||!note.trim()||!shift.trim()}>{tr('save')}</Button>
   </form>
  </div>}
 </section>;
}
