import {useCallback,useEffect,useRef,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database} from '@/integrations/supabase/types';
import {captureCorrectionIntent,correctionIntentKey,readCorrectionIntent,saveCorrectionIntent,clearCorrectionIntent,resolveCorrection,type CorrectionIntent,type CorrectionSelection,type CorrectionProof} from './tournamentCorrection';

type Identity={actorId:string;clubId:string;activeTournamentId:string|null;canApprove:boolean;denied:boolean};
type Journal={raw:string|null;intent:CorrectionIntent|null;failed:boolean};
type Outcome={intent:CorrectionIntent;proof:Exclude<CorrectionProof,{kind:'missing'}>};
export function useTournamentCorrection(client:SupabaseClient<Database>,backend:string,identity:Identity,onSettled:()=>void,onRetire:()=>void){
 const{actorId,clubId}=identity,key=correctionIntentKey(actorId,backend,clubId),identityRef=useRef(identity),settledRef=useRef(onSettled),retiredRef=useRef(onRetire);
 identityRef.current=identity;settledRef.current=onSettled;retiredRef.current=onRetire;
 const load=useCallback(():Journal=>{try{return{...readCorrectionIntent(localStorage,actorId,backend,clubId),failed:false};}catch{return{raw:null,intent:null,failed:true};}},[actorId,backend,clubId]);
 const[journal,setJournal]=useState<Journal>(load),[busy,setBusy]=useState(false),[issue,setIssue]=useState(''),[outcome,setOutcome]=useState<Outcome|null>(null);
 const alive=useRef(false),generation=useRef(0),flight=useRef<AbortController|null>(null),lastScope=useRef(JSON.stringify([identity.activeTournamentId,identity.canApprove]));
 const reload=useCallback(()=>{if(alive.current)setJournal(load());},[load]);
 const invalidate=useCallback(()=>{generation.current++;flight.current?.abort();flight.current=null;if(alive.current){setBusy(false);setOutcome(null);}},[]);
 const retire=useCallback(()=>{invalidate();retiredRef.current();},[invalidate]);
 useEffect(()=>{
  alive.current=true;reload();const storage=(event:StorageEvent)=>{if(event.key===key||event.key===null){retire();reload();settledRef.current();}};
  const visibility=()=>{retire();reload();if(!document.hidden)settledRef.current();},offline=()=>{retire();reload();};
  window.addEventListener('storage',storage);window.addEventListener('offline',offline);document.addEventListener('visibilitychange',visibility);
  return()=>{alive.current=false;invalidate();window.removeEventListener('storage',storage);window.removeEventListener('offline',offline);document.removeEventListener('visibilitychange',visibility);};
 },[key,reload,retire,invalidate]);
 useEffect(()=>{if(identity.denied)retire();},[identity.denied,retire]);
 useEffect(()=>{const next=JSON.stringify([identity.activeTournamentId,identity.canApprove]);if(lastScope.current!==next){lastScope.current=next;retire();reload();}},[identity.activeTournamentId,identity.canApprove,retire,reload]);
 const run=useCallback(async(make:()=>Promise<CorrectionIntent|{intent:CorrectionIntent;raw:string}>,resume:boolean)=>{
  if(!alive.current||identityRef.current.denied||flight.current||document.hidden||!navigator.onLine)return;
  const controller=new AbortController(),epoch=++generation.current,scope=JSON.stringify([identityRef.current.activeTournamentId,identityRef.current.canApprove]);flight.current=controller;setBusy(true);setIssue('');setOutcome(null);
  const current=()=>alive.current&&generation.current===epoch&&!controller.signal.aborted&&scope===JSON.stringify([identityRef.current.activeTournamentId,identityRef.current.canApprove]),deadline=setTimeout(()=>controller.abort(),12000);
  try{
   const made=await make();if(!current())return;let intent:CorrectionIntent,raw:string;
   if('intent'in made){intent=made.intent;raw=made.raw;if(localStorage.getItem(key)!==raw)throw Error('CORRECTION_INTENT_CHANGED');}
   else{intent=made;raw=await saveCorrectionIntent(localStorage,navigator.locks,intent,controller.signal);}
   if(!current())return;reload();const aborted=new Promise<never>((_,reject)=>controller.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
   const dispatch=async():Promise<CorrectionProof>=>{
    if(resume){const proof=await resolveCorrection(client,intent,'read',controller.signal);if(proof.kind!=='missing')return proof;if(!current())throw new DOMException('Aborted','AbortError');}
    if(identityRef.current.activeTournamentId!==intent.expected.targetTournamentId)throw Object.assign(Error('CORRECTION_TARGET_REQUIRED'),{reason:'target_required'});
    if(intent.operation==='approve'&&!identityRef.current.canApprove)throw Object.assign(Error('CORRECTION_OWNER_REQUIRED'),{reason:'not_allowed'});
    return resolveCorrection(client,intent,'apply',controller.signal);
   };
   const proof=await Promise.race([dispatch(),aborted]);if(!current())return;if(proof.kind==='missing')throw Error('CORRECTION_UNCONFIRMED');
   await clearCorrectionIntent(localStorage,navigator.locks,intent,raw,controller.signal);if(!current())return;reload();setOutcome({intent,proof});retiredRef.current();settledRef.current();
  }catch(error){if(alive.current&&generation.current===epoch){const saved=load();setJournal(saved);const reason=typeof error==='object'&&error&&'reason'in error?String(error.reason):'';
   setIssue(reason==='target_required'?'Chọn đúng giải đích của yêu cầu điều chỉnh trước khi tiếp tục.':reason==='not_allowed'?'Chưa xác minh được quyền xử lý điều chỉnh. Giữ nguyên yêu cầu đã lưu để kiểm tra lại.':saved.intent?'Chưa xác minh được kết quả điều chỉnh. Giữ nguyên yêu cầu đã lưu.':'Chưa lưu được yêu cầu hoặc trạng thái đã thay đổi. Hãy kiểm tra lại.');if(reason==='not_allowed')retiredRef.current();}}
  finally{clearTimeout(deadline);controller.abort();if(flight.current===controller)flight.current=null;if(alive.current&&generation.current===epoch)setBusy(false);}
 },[client,key,load,reload]);
 const begin=useCallback((operation:'request'|'approve',selection:CorrectionSelection,reason:string)=>run(async()=>{
  const who=identityRef.current;if(who.activeTournamentId!==selection.subject.targetTournamentId)throw Object.assign(Error('CORRECTION_TARGET_REQUIRED'),{reason:'target_required'});
  return captureCorrectionIntent(operation,{...selection,canApprove:selection.canApprove&&who.canApprove},actorId,backend,clubId,crypto.randomUUID(),reason);
 },false),[actorId,backend,clubId,run]);
 const resume=useCallback(()=>run(async()=>{const saved=readCorrectionIntent(localStorage,actorId,backend,clubId);if(!saved.intent||saved.raw===null)throw Error('CORRECTION_INTENT_MISSING');return{intent:saved.intent,raw:saved.raw};},true),[actorId,backend,clubId,run]);
 return{journal,busy,issue,outcome,begin,resume,retire};
}
