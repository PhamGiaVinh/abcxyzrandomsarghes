import {useCallback,useEffect,useRef,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database} from '@/integrations/supabase/types';
import {resultIntentKey,captureResultIntent,readResultIntent,saveResultIntent,clearResultIntent,readResultReceipt,applyResultIntent,type ResultIntent,type ResultView,type ResultSelection} from './tournamentResult';

type Journal={raw:string|null;intent:ResultIntent|null;failed:boolean};
export function useTournamentResult(client:SupabaseClient<Database>,view:ResultView|null,backend:string,identity:{actorId:string;clubId:string;tournamentId:string;denied:boolean},refresh:()=>void){
 const{actorId,clubId,tournamentId,denied}=identity,key=resultIntentKey(actorId,backend,clubId,tournamentId),viewRef=useRef(view);viewRef.current=view;
 const load=useCallback(():Journal=>{try{return{...readResultIntent(localStorage,actorId,backend,clubId,tournamentId),failed:false};}catch{return{raw:null,intent:null,failed:true};}},[actorId,backend,clubId,tournamentId]);
 const[journal,setJournal]=useState<Journal>(load),[busy,setBusy]=useState(false),[issue,setIssue]=useState(''),[notice,setNotice]=useState('');
 const alive=useRef(false),generation=useRef(0),flight=useRef<AbortController|null>(null),deniedRef=useRef(denied);deniedRef.current=denied;
 const reload=useCallback(()=>{if(alive.current)setJournal(load());},[load]);
 useEffect(()=>{
  alive.current=true;reload();const retire=()=>{generation.current++;flight.current?.abort();flight.current=null;};
  const storage=(e:StorageEvent)=>{if(e.key===key||e.key===null){reload();refresh();}},visibility=()=>{if(document.hidden){retire();setBusy(false);}else{reload();refresh();}},offline=()=>{retire();setBusy(false);};
  window.addEventListener('storage',storage);window.addEventListener('offline',offline);document.addEventListener('visibilitychange',visibility);
  return()=>{alive.current=false;retire();window.removeEventListener('storage',storage);window.removeEventListener('offline',offline);document.removeEventListener('visibilitychange',visibility);};
 },[key,reload,refresh]);
 useEffect(()=>{if(denied){generation.current++;flight.current?.abort();flight.current=null;setBusy(false);}},[denied]);
 const run=useCallback(async(make:()=>ResultIntent|{intent:ResultIntent;raw:string},resume:boolean)=>{
  if(!alive.current||deniedRef.current||flight.current||document.hidden||!navigator.onLine)return;
  const controller=new AbortController(),epoch=++generation.current;flight.current=controller;setBusy(true);setIssue('');setNotice('');
  const current=()=>alive.current&&generation.current===epoch&&!controller.signal.aborted,deadline=setTimeout(()=>controller.abort(),12000);
  try{
   const made=make();let intent:ResultIntent,raw:string;
   if('intent'in made){intent=made.intent;raw=made.raw;if(localStorage.getItem(key)!==raw)throw Error('RESULT_INTENT_CHANGED');}
   else{intent=made;raw=await saveResultIntent(localStorage,navigator.locks,intent,controller.signal);}
   if(!current())return;reload();
   const aborted=new Promise<never>((_,reject)=>controller.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
   const dispatch=async()=>{
    if(resume){const proof=await readResultReceipt(client,intent,controller.signal);if(proof.kind!=='missing')return proof;if(!current())throw new DOMException('Aborted','AbortError');}
    return applyResultIntent(client,intent,controller.signal);
   };
   const proof=await Promise.race([dispatch(),aborted]);if(!current())return;
   if(proof.kind==='missing')throw Error('RESULT_UNCONFIRMED');
   await clearResultIntent(localStorage,navigator.locks,intent,raw,controller.signal);if(!current())return;reload();
   setNotice(proof.kind==='not_applied'?'Yêu cầu cũ chưa được ghi; kết quả giải đã khóa. Hãy kiểm tra kết quả hiện tại.':{lock:'Đã khóa thứ hạng theo xác nhận của TD.',close:'Đã xác minh kết quả đóng tài chính.',issue:'Đã xác minh kết quả cấp vé.'}[intent.operation]);refresh();
  }catch{
   if(alive.current&&generation.current===epoch){const saved=load();setJournal(saved);setIssue(saved.intent?'Chưa xác minh được kết quả. Giữ nguyên yêu cầu đã lưu để kiểm tra lại.':'Chưa lưu được yêu cầu hoặc trạng thái giải đã thay đổi. Hãy kiểm tra lại trước khi xác nhận.');}
  }finally{clearTimeout(deadline);controller.abort();if(flight.current===controller)flight.current=null;if(alive.current&&generation.current===epoch)setBusy(false);}
 },[client,key,load,refresh,reload]);
 const begin=useCallback((operation:ResultIntent['operation'],selection:ResultSelection,shownScope:string)=>run(()=>{
  const v=viewRef.current;if(!v||v.actorId!==actorId||v.clubId!==clubId||v.tournamentId!==tournamentId||shownScope!==JSON.stringify(v))throw Error('RESULT_VIEW_CHANGED');
  return captureResultIntent(v,backend,crypto.randomUUID(),operation,selection);
 },false),[actorId,backend,clubId,run,tournamentId]);
 const resume=useCallback(()=>run(()=>{const saved=readResultIntent(localStorage,actorId,backend,clubId,tournamentId);if(!saved.intent||saved.raw===null)throw Error('RESULT_INTENT_MISSING');return{intent:saved.intent,raw:saved.raw};},true),[actorId,backend,clubId,run,tournamentId]);
 return{journal,busy,issue,notice,begin,resume};
}
