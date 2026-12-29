import {useCallback,useEffect,useRef,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database} from '@/integrations/supabase/types';
import {applyResultCorrection,clearResultCorrectionIntent,readResultCorrectionIntent,resultCorrectionKey,storeResultCorrectionIntent,type ResultCorrectionIntent} from './tournamentResultCorrection';

export function useTournamentResultCorrection(client:SupabaseClient<Database>,actorId:string,backend:string,clubId:string,tournamentId:string,denied:boolean,refresh:()=>void){
 const key=resultCorrectionKey(actorId,backend,clubId,tournamentId);
 const load=useCallback(()=>{try{return{...readResultCorrectionIntent(localStorage,actorId,backend,clubId,tournamentId),failed:false};}catch{return{raw:null,intent:null,failed:true};}},[actorId,backend,clubId,tournamentId]);
 const[journal,setJournal]=useState(load),[busy,setBusy]=useState(false),[issue,setIssue]=useState(''),[notice,setNotice]=useState('');
 const alive=useRef(false),generation=useRef(0),flight=useRef<AbortController|null>(null),deniedRef=useRef(denied);deniedRef.current=denied;
 const reload=useCallback(()=>{if(alive.current)setJournal(load());},[load]);
 useEffect(()=>{
  alive.current=true;reload();const retire=()=>{generation.current++;flight.current?.abort();flight.current=null;};
  const storage=(e:StorageEvent)=>{if(e.key===key||e.key===null){reload();refresh();}},visibility=()=>{if(document.hidden){retire();setBusy(false);}else{reload();refresh();}},offline=()=>{retire();setBusy(false);};
  window.addEventListener('storage',storage);window.addEventListener('offline',offline);document.addEventListener('visibilitychange',visibility);
  return()=>{alive.current=false;retire();window.removeEventListener('storage',storage);window.removeEventListener('offline',offline);document.removeEventListener('visibilitychange',visibility);};
 },[key,reload,refresh]);
 useEffect(()=>{if(denied){generation.current++;flight.current?.abort();flight.current=null;setBusy(false);}},[denied]);
 const run=useCallback(async(make:(()=>ResultCorrectionIntent)|null)=>{
  if(!alive.current||deniedRef.current||flight.current||document.hidden||!navigator.onLine)return;
  const controller=new AbortController(),epoch=++generation.current;flight.current=controller;setBusy(true);setIssue('');setNotice('');
  const current=()=>alive.current&&generation.current===epoch&&!controller.signal.aborted,deadline=setTimeout(()=>controller.abort(),12000);
  try{
   if(!navigator.locks)throw Error('RESULT_CORRECTION_LOCK_UNAVAILABLE');
   // A reload retries the exact saved nonce/payload. The parent APIs return the committed receipt.
   const work=navigator.locks.request(key,{signal:controller.signal},async()=>{
    if(!current()||deniedRef.current)throw new DOMException('Aborted','AbortError');
    let intent:ResultCorrectionIntent,raw:string;
    if(make){intent=make();raw=storeResultCorrectionIntent(localStorage,intent);}
    else{const saved=readResultCorrectionIntent(localStorage,actorId,backend,clubId,tournamentId);if(!saved.intent||saved.raw===null)throw Error('RESULT_CORRECTION_PENDING_MISSING');intent=saved.intent;raw=saved.raw;}
    reload();await applyResultCorrection(client,intent,controller.signal);if(!current())return;
    clearResultCorrectionIntent(localStorage,intent,raw);reload();
    setNotice(intent.operation==='correction'?'Đã ghi đề nghị sửa kết quả để đối chiếu. Kết quả gốc được giữ nguyên.':'Đã nối hồ sơ Thu ngân. Chưa đảo tiền hoặc cấp lại vé.');refresh();
   });
   const aborted=new Promise<never>((_,reject)=>controller.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
   await Promise.race([work,aborted]);
  }catch{if(alive.current&&generation.current===epoch){const saved=load();setJournal(saved);setIssue(saved.intent?'Chưa xác minh được phản hồi. Giữ yêu cầu đã lưu và kiểm tra lại cùng yêu cầu.':'Chưa lưu được yêu cầu hoặc dữ liệu đã đổi. Hãy kiểm tra lại.');}}
  finally{clearTimeout(deadline);controller.abort();if(flight.current===controller)flight.current=null;if(alive.current&&generation.current===epoch)setBusy(false);}
 },[actorId,backend,client,clubId,key,load,refresh,reload,tournamentId]);
 return{journal,busy,issue,notice,begin:(make:()=>ResultCorrectionIntent)=>run(make),resume:()=>run(null)};
}
