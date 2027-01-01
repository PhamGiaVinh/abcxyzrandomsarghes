import {useEffect,useRef,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {waitForManualPlayerResponse} from '@/lib/floorManualPlayerIntent';
import {canonicalVoiceJson} from '@/lib/trackerVoice/canonicalRequest';
import {parsePrintJobReceipt,parsePrintHistory,printJournalKey,readPrintJournal,persistPrintJournal,readPrintObservation,persistPrintObservation,matchPrintIntent,
 type PrintScope,type PrintIntent,type PrintStage,type PrintJob,type PrintJobReceipt,type PrintObservation,type PrintEvent} from '@/lib/fnbPrintJobIntent';
const rpc=supabase.rpc.bind(supabase) as unknown as(name:string,args:Record<string,unknown>)=>PromiseLike<{data:unknown;error:unknown;status?:number}>;
type Journal=ReturnType<typeof readPrintJournal>;type Observation=ReturnType<typeof readPrintObservation>;
type State={key:string;loading:boolean;verified:boolean;blocked:boolean;busy:boolean;accessDenied:boolean;error:string|null;history:PrintJobReceipt[];current:PrintJobReceipt|null;pending:Journal;observation:Observation};
type NativePrint=(job:PrintJob)=>Promise<void>;
class AccessDenied extends Error{}
class RejectedRequest extends Error{constructor(){super('fnbPrintJob.rejected');}}
/** Caller remounts on credential replacement. No credentials or receipt PII are journaled.
 * NativePrint is the ONLY print entry. A false/undefined result does not prove
 * nothing printed: the native call may have succeeded with its audit ACK lost.
 * Consumers render phases/events; they must never retry printing on that result.
 */
export function useFnbPrintJobs(scope:PrintScope){
 let key='';try{key=printJournalKey(scope);}catch{/* Invalid scope cannot write. */}
 const [state,setState]=useState<State>({key,loading:true,verified:false,blocked:true,busy:false,accessDenied:false,error:null,history:[],current:null,pending:null,observation:null});
 const alive=useRef<{key:string}|null>(null),writing=useRef(false),readEpoch=useRef(0);
 type Life={key:string};const live=(token:Life)=>alive.current===token&&token.key===key;
 const patch=(token:Life,change:Partial<State>)=>{if(live(token))setState(old=>({...old,key,...change}));};
 const call=async(name:string,args:Record<string,unknown>)=>{const r=await waitForManualPlayerResponse(rpc(name,args));if(r.error){const e=r.error as {code?:unknown;message?:unknown};if(r.status===401||r.status===403||e.code==='42501')throw new AccessDenied();
  if(r.status===400&&e.code==='22023'&&['fnb_print_order_unavailable','fnb_print_receipt_changed','fnb_print_config_changed'].includes(String(e.message)))throw new RejectedRequest();
  throw Error('fnbPrintJob.unknown');}return r.data;};
 const auth={p_club_id:scope.clubId,p_expected_actor:scope.actorId};
 const slots=()=>({pending:readPrintJournal(localStorage,scope),observation:readPrintObservation(localStorage,scope)});
 const refreshSlots=(token:Life)=>{const s=slots();patch(token,{pending:s.pending?.stage==='settled'?null:s.pending,observation:s.observation?.state==='settled'?null:s.observation});return s;};
 const adopt=(token:Life,receipt:PrintJobReceipt)=>{if(!live(token))return;setState(old=>{const entries=receipt.job?[receipt,...old.history.filter(r=>r.job?.id!==receipt.job!.id)]:old.history;
  const root=entries.find(r=>r.job?.originalJobId===null),history=entries.slice(0,50);if(root&&!history.includes(root))history[49]=root;
  return{...old,current:receipt,history};});};
 const owns=(i:PrintIntent)=>{const s=readPrintJournal(localStorage,scope);if(!s||s.stage==='settled'||canonicalVoiceJson(s.intent)!==canonicalVoiceJson(i))throw Error('fnbPrintJob.retired');return s;};
 const advance=(token:Life,i:PrintIntent,stage:PrintStage)=>{if(!live(token))throw Error('fnbPrintJob.retired');owns(i);persistPrintJournal(localStorage,i,stage);refreshSlots(token);};
 const exact=async(requestId:string)=>parsePrintJobReceipt(await call('fnb_get_print_job_v1',{...auth,p_request_id:requestId}),scope,requestId);
 const history=async(token:Life)=>{const epoch=++readEpoch.current;const entries=parsePrintHistory(await call('fnb_list_print_jobs_for_point_v1',{...auth,p_order_id:scope.orderId,p_point:scope.point}),scope);
  if(!live(token)||readEpoch.current!==epoch)return null;patch(token,{history:entries,verified:true,loading:false,blocked:false,accessDenied:false});return entries;};
 const observed=(events:PrintEvent[],i:PrintObservation)=>events.some(e=>e.reportedBy===scope.actorId&&e.type===i.event&&e.copyNumber===(i.copyNumber??0)&&e.reason===i.reason);
 const finishObservation=async(token:Life,i:PrintObservation,send:boolean)=>{
  const own=readPrintObservation(localStorage,scope);if(!own||own.state!=='pending'||canonicalVoiceJson(own.intent)!==canonicalVoiceJson(i))throw Error('fnbPrintJob.retired');
  let receipt=await exact(i.jobRequestId);if(!live(token))return false;if(receipt.job?.id!==i.jobId)throw Error('fnbPrintJob.invalid');
  const semanticExists=(r:PrintJobReceipt)=>r.events.some(e=>e.type===i.event&&e.copyNumber===(i.copyNumber??0));
  if(!semanticExists(receipt)&&send){try{await call('fnb_record_print_observation_v1',{...auth,p_job_id:i.jobId,p_event_request_id:i.requestId,p_event:i.event,p_copy_number:i.copyNumber,p_reason:i.reason});}catch(e){if(e instanceof AccessDenied)throw e;}
   if(!live(token))return false;receipt=await exact(i.jobRequestId);}
  if(!live(token))return false;if(receipt.job?.id!==i.jobId)throw Error('fnbPrintJob.invalid');adopt(token,receipt);
  if(!semanticExists(receipt)){refreshSlots(token);patch(token,{error:'fnbPrintJob.auditUnknown'});return false;}
  persistPrintObservation(localStorage,i,true);const s=readPrintJournal(localStorage,scope);
  if(s?.stage==='observing'&&s.intent.requestId===i.jobRequestId)persistPrintJournal(localStorage,s.intent,'settled');refreshSlots(token);patch(token,{error:observed(receipt.events,i)?null:'fnbPrintJob.observationExists'});return true;
 };
 const reconcile=async(token:Life,retry:boolean)=>{
  let s=refreshSlots(token);const entries=await history(token);if(!live(token)||entries===null)return;
  if(s.observation?.state==='pending'){await finishObservation(token,s.observation.intent,retry);if(!live(token))return;s=refreshSlots(token);}
  if(s.pending&&s.pending.stage!=='settled'){
   const i=s.pending.intent;let receipt=await exact(i.requestId);if(!live(token))return;owns(i);
   if(!receipt.job&&retry&&s.pending.stage==='creating'){
    try{await call('fnb_create_print_job_v1',createArgs(i));}catch(e){if(e instanceof AccessDenied||e instanceof RejectedRequest)throw e;}receipt=await exact(i.requestId);
   }
   if(!live(token))return;owns(i);if(!receipt.job){patch(token,{error:'fnbPrintJob.createUnknown'});return;}
   if(!matchPrintIntent(receipt.job,i))throw Error('fnbPrintJob.invalid');adopt(token,receipt);
   if(receipt.events.some(e=>e.type==='browser_dialog_opened')&&s.observation?.state!=='pending')advance(token,i,'settled');
   else if(s.pending.stage==='creating'){advance(token,i,'created');patch(token,{error:'fnbPrintJob.createdRecovered'});}
   else if(receipt.events.some(e=>e.type==='dispatch_authorized'))patch(token,{error:'fnbPrintJob.grantUnknown'});
  }else if(entries.length)adopt(token,entries[0]);
 };
 function createArgs(i:PrintIntent){return{...auth,p_order_id:i.orderId,p_point:i.point,p_request_id:i.requestId,p_config_revision:i.configRevision,p_copy_numbers:i.copyNumbers,p_original_job_id:i.originalJobId};}
 const denied=(token:Life,e:unknown)=>{if(e instanceof AccessDenied)patch(token,{error:'fnbPrintJob.forbidden',accessDenied:true,current:null,history:[],verified:false});
  else patch(token,{error:e instanceof Error&&e.message.startsWith('fnbPrintJob.')?e.message:'fnbPrintJob.unknown'});};
 const run=async<T,>(operation:(token:Life)=>Promise<T>):Promise<T|undefined>=>{
  const token=alive.current;if(!token||!live(token)||writing.current)return;
  try{if(!key||!navigator.locks?.request)throw Error('fnbPrintJob.storageError');slots();}catch{patch(token,{blocked:true,loading:false,error:'fnbPrintJob.storageError'});return;}
  writing.current=true;patch(token,{busy:true,error:null});
  try{return await navigator.locks.request(key,async()=>{if(!live(token))return;return operation(token);});}
  catch(e){denied(token,e);}finally{if(live(token)){writing.current=false;patch(token,{busy:false});}}
 };
 useEffect(()=>{
  const token={key};alive.current=token;writing.current=false;
  const init=async()=>{let journalReady=false;try{if(!key||!navigator.locks?.request)throw Error('fnbPrintJob.storageError');const s=refreshSlots(token);journalReady=true;const entries=await history(token);if(!live(token)||entries===null)return;
   const request=s.observation?.state==='pending'?s.observation.intent.jobRequestId:s.pending?.stage!=='settled'?s.pending?.intent.requestId:null;
   if(request){const receipt=await exact(request);if(live(token))adopt(token,receipt);}else if(entries.length)adopt(token,entries[0]);
  }catch(e){if(e instanceof AccessDenied)denied(token,e);else patch(token,{blocked:!journalReady,error:!journalReady?'fnbPrintJob.storageError':'fnbPrintJob.loadError'});}finally{patch(token,{loading:false});}};
  void init();const changed=(event:StorageEvent)=>{if(event.key===null||event.key===key||event.key===key+':observation'){try{refreshSlots(token);}catch{patch(token,{blocked:true,error:'fnbPrintJob.storageError'});}}};window.addEventListener('storage',changed);
  return()=>{if(alive.current===token)alive.current=null;window.removeEventListener('storage',changed);};
  // Parent fences credential changes; all callbacks additionally fence this scope key.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[key]);
 const dispatch=async(token:Life,i:PrintIntent,native:NativePrint)=>{
  const s=owns(i);if(!['created','claiming'].includes(s.stage))return false;
  const current=await exact(i.requestId);if(!live(token))return false;owns(i);if(!current.job||!matchPrintIntent(current.job,i))throw Error('fnbPrintJob.invalid');adopt(token,current);
  if(current.events.some(e=>e.type==='dispatch_authorized')){patch(token,{error:'fnbPrintJob.grantUnknown'});return false;}
  advance(token,i,'claiming');let raw:unknown;
  try{raw=await call('fnb_claim_print_dispatch_v1',{...auth,p_job_id:current.job.id});}catch(e){if(e instanceof AccessDenied||e instanceof RejectedRequest)throw e;patch(token,{error:'fnbPrintJob.grantUnknown'});return false;}
  if(!live(token))return false;owns(i);const receipt=parsePrintJobReceipt(raw,scope,i.requestId);if(!receipt.job||!matchPrintIntent(receipt.job,i))throw Error('fnbPrintJob.invalid');adopt(token,receipt);
  if((raw as {dispatch_granted?:unknown}).dispatch_granted!==true){patch(token,{error:'fnbPrintJob.grantUnknown'});return false;}
  if(!receipt.events.some(e=>e.type==='dispatch_authorized'&&e.reportedBy===scope.actorId))throw Error('fnbPrintJob.invalid');
  advance(token,i,'may_have_printed');if(!live(token))return false;owns(i);await native(receipt.job);if(!live(token))return false;owns(i);
  const observation:PrintObservation={...scope,requestId:crypto.randomUUID(),jobId:receipt.job.id,jobRequestId:i.requestId,event:'browser_dialog_opened',copyNumber:null,reason:null};
  persistPrintObservation(localStorage,observation);advance(token,i,'observing');return finishObservation(token,observation,true);
 };
 const start=(draft:Pick<PrintIntent,'configRevision'|'copyNumbers'|'originalJobId'>,native:NativePrint)=>run(async token=>{
  if(!state.verified||state.loading||state.accessDenied)return false;const s=refreshSlots(token);if(s.pending?.stage!=='settled'&&s.pending||s.observation?.state==='pending'){patch(token,{error:'fnbPrintJob.pending'});return false;}
  const intent:PrintIntent={...scope,...draft,requestId:crypto.randomUUID()};persistPrintJournal(localStorage,intent,'creating');refreshSlots(token);let raw:unknown,confirmed=false;
  try{raw=await call('fnb_create_print_job_v1',createArgs(intent));confirmed=(raw as {replayed?:unknown}).replayed===false;}catch(e){if(e instanceof AccessDenied||e instanceof RejectedRequest)throw e;}
  if(!live(token))return false;owns(intent);const receipt=confirmed?parsePrintJobReceipt(raw,scope,intent.requestId):await exact(intent.requestId);
  if(!live(token))return false;owns(intent);if(!receipt.job){patch(token,{error:'fnbPrintJob.createUnknown'});return false;}if(!matchPrintIntent(receipt.job,intent))throw Error('fnbPrintJob.invalid');adopt(token,receipt);advance(token,intent,'created');
  if(!confirmed){patch(token,{error:'fnbPrintJob.createdRecovered'});return false;}return dispatch(token,intent,native);
 });
 const continuePrint=(native:NativePrint)=>run(async token=>{const s=refreshSlots(token);if(!s.pending||s.pending.stage==='settled'||s.observation?.state==='pending')return false;return dispatch(token,s.pending.intent,native);});
 const recover=()=>run(token=>reconcile(token,true));
 const reviewed=()=>run(async token=>{const s=refreshSlots(token);if(!s.pending||s.pending.stage==='settled'||s.observation?.state==='pending')return;await history(token);const receipt=await exact(s.pending.intent.requestId);if(!live(token))return;owns(s.pending.intent);if(receipt.job)adopt(token,receipt);advance(token,s.pending.intent,'settled');patch(token,{error:'fnbPrintJob.reviewed'});});
 const observe=(receipt:PrintJobReceipt,event:'paper_confirmed'|'print_failed',copyNumber:number,reason:string|null)=>run(async token=>{
  const job=receipt.job;if(!job||job.clubId!==scope.clubId||job.orderId!==scope.orderId||job.point!==scope.point||!job.copyNumbers.includes(copyNumber))throw Error('fnbPrintJob.invalid');
  if(!receipt.events.some(e=>e.type==='dispatch_authorized')||event==='paper_confirmed'&&!receipt.events.some(e=>e.type==='browser_dialog_opened'))throw Error('fnbPrintJob.invalid');
  const s=refreshSlots(token);if(s.observation?.state==='pending')throw Error('fnbPrintJob.auditUnknown');
  const i:PrintObservation={...scope,requestId:crypto.randomUUID(),jobId:job.id,jobRequestId:job.requestId,event,copyNumber,reason};persistPrintObservation(localStorage,i);refreshSlots(token);return finishObservation(token,i,true);
 });
 const visible=state.key===key;
 return{...state,loading:!visible||state.loading,history:visible?state.history:[],current:visible?state.current:null,start,continuePrint,recover,reviewed,observe,
  select:(receipt:PrintJobReceipt)=>{const token=alive.current;if(token&&live(token)&&!writing.current)adopt(token,receipt);}};
}
