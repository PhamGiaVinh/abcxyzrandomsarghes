import {useCallback,useEffect,useRef,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database} from '@/integrations/supabase/types';
import {blindIntentKey,blindPlacementScope,captureBlindIntent,readBlindIntent,saveBlindIntent,clearBlindIntent,confirmBlindIntent,type BlindIntent,type BlindPlacement} from './tournamentBlind';

type Journal={raw:string|null;intent:BlindIntent|null;failed:boolean};
export function useTournamentBlind(client:SupabaseClient<Database>,view:BlindPlacement|null,backend:string,identity:{actorId:string;tableId:string;denied:boolean},refresh:()=>void){
 const{actorId,tableId,denied}=identity,key=blindIntentKey(actorId,backend,tableId),viewRef=useRef(view);viewRef.current=view;
 const load=useCallback(():Journal=>{try{return{...readBlindIntent(localStorage,actorId,backend,tableId),failed:false};}catch{return{raw:null,intent:null,failed:true};}},[actorId,backend,tableId]);
 const[journal,setJournal]=useState<Journal>(load),[busy,setBusy]=useState(false),[issue,setIssue]=useState(''),[notice,setNotice]=useState('');
 const alive=useRef(false),generation=useRef(0),flight=useRef<AbortController|null>(null),deniedRef=useRef(denied);deniedRef.current=denied;
 const reload=useCallback(()=>{if(alive.current)setJournal(load());},[load]);
 useEffect(()=>{
  alive.current=true;reload();
  const retire=()=>{generation.current++;flight.current?.abort();flight.current=null;};
  const storage=(e:StorageEvent)=>{if(e.key===key||e.key===null){reload();refresh();}};
  const visibility=()=>{if(document.hidden){retire();setBusy(false);}else{reload();refresh();}};
  const offline=()=>{retire();setBusy(false);};
  window.addEventListener('storage',storage);window.addEventListener('offline',offline);document.addEventListener('visibilitychange',visibility);
  return()=>{alive.current=false;retire();window.removeEventListener('storage',storage);window.removeEventListener('offline',offline);document.removeEventListener('visibilitychange',visibility);};
 },[key,reload,refresh]);
 useEffect(()=>{if(denied){generation.current++;flight.current?.abort();flight.current=null;setBusy(false);}},[denied]);
 const run=useCallback(async(make:()=>BlindIntent|{intent:BlindIntent;raw:string})=>{
  if(!alive.current||deniedRef.current||flight.current||document.hidden||!navigator.onLine)return;
  const controller=new AbortController(),epoch=++generation.current;flight.current=controller;setBusy(true);setIssue('');setNotice('');
  const current=()=>alive.current&&generation.current===epoch&&!controller.signal.aborted;
  const deadline=setTimeout(()=>controller.abort(),12000);
  try{
   const made=make();let intent:BlindIntent,raw:string;
   if('intent'in made){intent=made.intent;raw=made.raw;if(localStorage.getItem(key)!==raw)throw Error('BLIND_INTENT_CHANGED');}
   else{intent=made;raw=await saveBlindIntent(localStorage,navigator.locks,intent,controller.signal);}
   if(!current())return;reload();
   const aborted=new Promise<never>((_,reject)=>controller.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
   await Promise.race([confirmBlindIntent(client,intent,controller.signal),aborted]);if(!current())return;
   await clearBlindIntent(localStorage,navigator.locks,intent,raw,controller.signal);if(!current())return;
   reload();setNotice('Đã xác minh vị trí blinds cho ván đã chọn.');refresh();
  }catch{
   if(alive.current&&generation.current===epoch){const saved=load();setJournal(saved);setIssue(saved.intent?'Chưa xác minh được kết quả. Giữ nguyên yêu cầu đã lưu để kiểm tra lại.':'Chưa lưu được xác nhận hoặc lựa chọn đã thay đổi. Hãy kiểm tra lại vị trí và thử lại.');}
  }finally{clearTimeout(deadline);controller.abort();if(flight.current===controller)flight.current=null;if(alive.current&&generation.current===epoch)setBusy(false);}
 },[client,key,load,refresh,reload]);
 const confirm=useCallback((buttonSeat:number,reason:string,shownScope:string)=>run(()=>{
  const v=viewRef.current;
  if(!v||v.actorId!==actorId||v.tableId!==tableId||shownScope==='none'||shownScope!==blindPlacementScope(v))throw Error('BLIND_CHOICE_CHANGED');
  return captureBlindIntent(v,backend,crypto.randomUUID(),buttonSeat,reason);
 }),[actorId,backend,run,tableId]);
 const resume=useCallback(()=>run(()=>{
  const saved=readBlindIntent(localStorage,actorId,backend,tableId);
  if(!saved.intent||saved.raw===null)throw Error('BLIND_INTENT_MISSING');return{intent:saved.intent,raw:saved.raw};
 }),[actorId,backend,run,tableId]);
 return{journal,busy,issue,notice,confirm,resume};
}
