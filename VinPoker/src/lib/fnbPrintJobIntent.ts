import {canonicalVoiceJson} from './trackerVoice/canonicalRequest';
import {fnbShiftBackend} from './fnbShiftIntent';
import {validFnbPrintCopies,type FnbPrintCopy} from './fnbPrintConfig';
import type {FnbReceipt} from './fnbReceipt';

export type PrintScope={actorId:string;clubId:string;orderId:string;point:string;backend:string};
export type PrintIntent=PrintScope&{requestId:string;configRevision:number;copyNumbers:number[];originalJobId:string|null};
export type PrintStage='creating'|'created'|'claiming'|'may_have_printed'|'observing'|'settled';
export type PrintObservation=PrintScope&{requestId:string;jobId:string;jobRequestId:string;event:'browser_dialog_opened'|'paper_confirmed'|'print_failed';copyNumber:number|null;reason:string|null};
export type PrintJob={id:string;clubId:string;orderId:string;point:string;requestId:string;createdBy:string;createdAt:string;originalJobId:string|null;copyNumbers:number[];configRevision:number;copies:FnbPrintCopy[];receipt:FnbReceipt};
export type PrintEvent={id:string;requestId:string;jobId:string;reportedBy:string;type:'dispatch_authorized'|PrintObservation['event'];copyNumber:number;reason:string|null;createdAt:string};
export type PrintJobReceipt={job:PrintJob|null;events:PrintEvent[]};
type Store=Pick<Storage,'getItem'|'setItem'>;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v);
const integer=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v);
const date=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const text=(v:unknown):v is string|null=>v===null||typeof v==='string';
const point=(v:unknown):v is string=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=64;
const numbers=(v:unknown):v is number[]=>Array.isArray(v)&&v.length>0&&v.length<=4&&v.every((n,i)=>integer(n)&&n>=1&&n<=4&&(i===0||n>v[i-1]));
function fail():never{throw Error('fnbPrintJob.invalid');}
function scopeValid(s:PrintScope){if(![s.actorId,s.clubId,s.orderId].every(uuid)||!point(s.point)||s.backend!==fnbShiftBackend(s.backend))fail();}

export function parsePrintJobReceipt(value:unknown,scope:PrintScope,requestId?:string):PrintJobReceipt{
 scopeValid(scope);if(!object(value)||value.ok!==true||!Array.isArray(value.events))fail();
 if(value.job===null){if(value.events.length)fail();return {job:null,events:[]};}
 const j=value.job;if(!object(j)||!uuid(j.id)||j.club_id!==scope.clubId||j.order_id!==scope.orderId||j.point!==scope.point
  ||!uuid(j.request_id)||requestId!==undefined&&j.request_id!==requestId||!uuid(j.created_by)||!date(j.created_at)
  ||!(j.original_job_id===null||uuid(j.original_job_id)&&j.original_job_id!==j.id)||!numbers(j.copy_numbers)
  ||!object(j.config_snapshot)||j.config_snapshot.point!==scope.point||!integer(j.config_snapshot.revision)||j.config_snapshot.revision<1
  ||!validFnbPrintCopies(j.config_snapshot.copies))fail();
 const configuredCopies=j.config_snapshot.copies;if(j.copy_numbers.some(n=>n>configuredCopies.length))fail();
 const r=j.receipt_snapshot;if(!object(r)||r.order_id!==scope.orderId||r.club_id!==scope.clubId||typeof r.club_name!=='string'||!r.club_name.trim()
  ||!date(r.paid_at)||![r.reference,r.table_label,r.customer_name].every(text)||!['cash','bank_transfer'].includes(String(r.payment_method))
  ||typeof r.complimentary!=='boolean'||!integer(r.total)||r.total<0||r.complimentary&&r.total!==0||!Array.isArray(r.items)||!r.items.length)fail();
 const itemIds=new Set<string>();const items=r.items.map(item=>{if(!object(item)||!uuid(item.id)||itemIds.has(item.id)||typeof item.name!=='string'||!item.name.trim()
  ||!integer(item.quantity)||item.quantity<1||!integer(item.unit_price)||item.unit_price<0)fail();itemIds.add(item.id);return{id:item.id,name:item.name,quantity:item.quantity,unitPrice:item.unit_price};});
 const receipt:FnbReceipt={orderId:scope.orderId,clubId:scope.clubId,clubName:r.club_name,reference:r.reference as string|null,paidAt:r.paid_at,
  tableLabel:r.table_label as string|null,customerName:r.customer_name as string|null,paymentMethod:r.payment_method as FnbReceipt['paymentMethod'],complimentary:r.complimentary,total:r.total,items};
 const job:PrintJob={id:j.id,clubId:scope.clubId,orderId:scope.orderId,point:scope.point,requestId:j.request_id,createdBy:j.created_by,createdAt:j.created_at,
  originalJobId:j.original_job_id as string|null,copyNumbers:[...j.copy_numbers],configRevision:j.config_snapshot.revision,copies:j.config_snapshot.copies.map(c=>({...c})),receipt};
 const ids=new Set<string>(),semantic=new Set<string>();
 const events:PrintEvent[]=value.events.map(e=>{if(!object(e)||!uuid(e.id)||ids.has(e.id)||e.job_id!==job.id||e.club_id!==scope.clubId||!uuid(e.event_request_id)
  ||!uuid(e.reported_by)||!['dispatch_authorized','browser_dialog_opened','paper_confirmed','print_failed'].includes(String(e.event_type))
  ||!integer(e.copy_number)||!date(e.created_at)||!text(e.reason))fail();
  const type=e.event_type as PrintEvent['type'];if(type==='dispatch_authorized'||type==='browser_dialog_opened'){if(e.copy_number!==0||e.reason!==null||e.reported_by!==job.createdBy)fail();}
  else if(!job.copyNumbers.includes(e.copy_number)||type==='paper_confirmed'&&e.reason!==null||type==='print_failed'&&(typeof e.reason!=='string'||!e.reason.trim()||e.reason.trim().length>240))fail();
  const key=type+':'+e.copy_number;if(semantic.has(key))fail();ids.add(e.id);semantic.add(key);
  return{id:e.id,requestId:e.event_request_id,jobId:job.id,reportedBy:e.reported_by,type,copyNumber:e.copy_number,reason:e.reason,createdAt:e.created_at};
 });
 if(events.some(e=>e.type!=='dispatch_authorized')&&!events.some(e=>e.type==='dispatch_authorized')||events.some(e=>e.type==='paper_confirmed')&&!events.some(e=>e.type==='browser_dialog_opened'))fail();
 return{job,events};
}
export function parsePrintHistory(value:unknown,scope:PrintScope):PrintJobReceipt[]{
 scopeValid(scope);if(!object(value)||value.ok!==true||!Array.isArray(value.jobs)||value.jobs.length>50)fail();const ids=new Set<string>();
 return value.jobs.map(entry=>{if(!object(entry)||!object(entry.job)||!point(entry.job.point))fail();const parsed=parsePrintJobReceipt(entry,{...scope,point:entry.job.point});
  if(!parsed.job||ids.has(parsed.job.id))fail();ids.add(parsed.job.id);return parsed;}).filter(entry=>entry.job?.point===scope.point);
}
export function matchPrintIntent(job:PrintJob,i:PrintIntent){return job.createdBy===i.actorId&&job.clubId===i.clubId&&job.orderId===i.orderId&&job.point===i.point
 &&job.requestId===i.requestId&&job.originalJobId===i.originalJobId&&job.configRevision===i.configRevision&&canonicalVoiceJson(job.copyNumbers)===canonicalVoiceJson(i.copyNumbers);}

export function printJournalKey(scope:PrintScope){scopeValid(scope);return `vinpoker:fnb-print:v1:${JSON.stringify([scope.backend,scope.actorId,scope.clubId,scope.orderId,scope.point])}`;}
function intentValid(value:unknown,scope:PrintScope):PrintIntent{
 if(!object(value)||Object.keys(value).length!==9||!Object.entries(scope).every(([k,v])=>value[k]===v)||!uuid(value.requestId)||!integer(value.configRevision)||value.configRevision<1
  ||!numbers(value.copyNumbers)||!(value.originalJobId===null||uuid(value.originalJobId)))fail();return value as PrintIntent;
}
const stages:PrintStage[]=['creating','created','claiming','may_have_printed','observing','settled'];
export function readPrintJournal(store:Store,scope:PrintScope):{intent:PrintIntent;stage:PrintStage}|null{
 const raw=store.getItem(printJournalKey(scope));if(raw===null)return null;const row:unknown=JSON.parse(raw);
 if(!object(row)||Object.keys(row).length!==2||!stages.includes(row.stage as PrintStage))fail();return{intent:intentValid(row.intent,scope),stage:row.stage as PrintStage};
}
export function persistPrintJournal(store:Store,intent:PrintIntent,stage:PrintStage){
 const scope:PrintScope={actorId:intent.actorId,clubId:intent.clubId,orderId:intent.orderId,point:intent.point,backend:intent.backend};scopeValid(scope);intentValid(intent,scope);
 if(!stages.includes(stage))fail();const prior=readPrintJournal(store,scope),same=prior&&canonicalVoiceJson(prior.intent)===canonicalVoiceJson(intent);
 if(prior&&!same&&prior.stage!=='settled'||prior&&same&&stages.indexOf(stage)<stages.indexOf(prior.stage)||(!prior||!same)&&stage!=='creating')fail();
 const key=printJournalKey(scope),raw=canonicalVoiceJson({intent,stage});store.setItem(key,raw);if(store.getItem(key)!==raw)fail();
}
function observationValid(value:unknown,scope:PrintScope):PrintObservation{
 if(!object(value)||Object.keys(value).length!==11||!Object.entries(scope).every(([k,v])=>value[k]===v)||![value.requestId,value.jobId,value.jobRequestId].every(uuid))fail();
 if(value.event==='browser_dialog_opened'){if(value.copyNumber!==null||value.reason!==null)fail();}
 else if(!['paper_confirmed','print_failed'].includes(String(value.event))||!integer(value.copyNumber)||value.copyNumber<1||value.copyNumber>4
  ||value.event==='paper_confirmed'&&value.reason!==null||value.event==='print_failed'&&(typeof value.reason!=='string'||!value.reason.trim()||value.reason.trim().length>240))fail();
 return value as PrintObservation;
}
export function readPrintObservation(store:Store,scope:PrintScope):{intent:PrintObservation;state:'pending'|'settled'}|null{
 const raw=store.getItem(printJournalKey(scope)+':observation');if(raw===null)return null;const row:unknown=JSON.parse(raw);if(!object(row)||Object.keys(row).length!==2||!['pending','settled'].includes(String(row.state)))fail();return{intent:observationValid(row.intent,scope),state:row.state as 'pending'|'settled'};
}
export function persistPrintObservation(store:Store,intent:PrintObservation,settled=false){
 const scope:PrintScope={actorId:intent.actorId,clubId:intent.clubId,orderId:intent.orderId,point:intent.point,backend:intent.backend};observationValid(intent,scope);
 const prior=readPrintObservation(store,scope),same=prior&&canonicalVoiceJson(prior.intent)===canonicalVoiceJson(intent);
 if(prior?.state==='pending'&&!same||settled&&!same||prior?.state==='settled'&&same&&!settled)fail();
 const key=printJournalKey(scope)+':observation',raw=canonicalVoiceJson({intent,state:settled?'settled':'pending'});store.setItem(key,raw);if(store.getItem(key)!==raw)fail();
}
