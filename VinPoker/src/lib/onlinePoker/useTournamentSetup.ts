import {useCallback,useEffect,useRef,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database} from '@/integrations/supabase/types';
import {setupIntentKey,captureSetupIntent,readSetupIntent,saveSetupIntent,clearSetupIntent,applySetupIntent,type SetupIntent,type SetupView,type SetupChoices} from './tournamentSetup';

type Journal={raw:string|null;intent:SetupIntent|null;failed:boolean};
export function useTournamentSetup(client:SupabaseClient<Database>,view:SetupView|null,backend:string,identity:{actorId:string;clubId:string;tournamentId:string;denied:boolean},refresh:()=>void){
 const{actorId,clubId,tournamentId,denied}=identity,key=setupIntentKey(actorId,backend,clubId,tournamentId),viewRef=useRef(view);viewRef.current=view;
 const load=useCallback(():Journal=>{try{return{...readSetupIntent(localStorage,actorId,backend,clubId,tournamentId),failed:false};}catch{return{raw:null,intent:null,failed:true};}},[actorId,backend,clubId,tournamentId]);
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
 const run=useCallback(async(make:()=>SetupIntent|{intent:SetupIntent;raw:string})=>{
  if(!alive.current||deniedRef.current||flight.current||document.hidden||!navigator.onLine)return;
  const controller=new AbortController(),epoch=++generation.current;flight.current=controller;setBusy(true);setIssue('');setNotice('');
  const current=()=>alive.current&&generation.current===epoch&&!controller.signal.aborted,deadline=setTimeout(()=>controller.abort(),12000);
  try{
   const made=make();let intent:SetupIntent,raw:string;
   if('intent'in made){intent=made.intent;raw=made.raw;if(localStorage.getItem(key)!==raw)throw Error('SETUP_INTENT_CHANGED');}
   else{intent=made;raw=await saveSetupIntent(localStorage,navigator.locks,intent,controller.signal);}
   if(!current())return;reload();
   const aborted=new Promise<never>((_,reject)=>controller.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
   const proof=await Promise.race([applySetupIntent(client,intent,controller.signal),aborted]);if(!current())return;
   await clearSetupIntent(localStorage,navigator.locks,intent,raw,controller.signal);if(!current())return;reload();
   if(proof.status==='rejected')setNotice(proof.reason==='tournament_setup_levels_changed'?'Yêu cầu chưa được áp dụng. Cấu trúc blinds đã thay đổi; hãy kiểm tra cấu trúc mới rồi xác nhận lại.':'Yêu cầu chưa được áp dụng. Hãy kiểm tra trạng thái mới và điều kiện của giải trước khi xác nhận lại.');
   else setNotice({prepare:'Đã lưu cấu hình chơi và danh sách entry của giải.',open_tables:'Đã liên kết bàn chơi với đúng bàn và ghế của giải.',activate:'Đã kích hoạt giải với phương án tài trợ đã khóa.'}[intent.operation]);
   refresh();
  }catch{
   if(alive.current&&generation.current===epoch){const saved=load();setJournal(saved);setIssue(saved.intent?'Chưa xác minh được kết quả. Giữ nguyên yêu cầu đã lưu để kiểm tra lại.':'Chưa lưu được yêu cầu hoặc cấu hình đã thay đổi. Hãy kiểm tra lại rồi xác nhận.');}
  }finally{clearTimeout(deadline);controller.abort();if(flight.current===controller)flight.current=null;if(alive.current&&generation.current===epoch)setBusy(false);}
 },[client,key,load,refresh,reload]);
 const begin=useCallback((op:SetupIntent['operation'],selection:SetupChoices|undefined,shownScope:string)=>run(()=>{
  const v=viewRef.current;if(!v||v.actorId!==actorId||v.clubId!==clubId||v.tournamentId!==tournamentId||shownScope!==JSON.stringify(v))throw Error('SETUP_VIEW_CHANGED');
  return captureSetupIntent(v,backend,crypto.randomUUID(),op,selection);
 }),[actorId,backend,clubId,run,tournamentId]);
 const resume=useCallback(()=>run(()=>{const saved=readSetupIntent(localStorage,actorId,backend,clubId,tournamentId);if(!saved.intent||saved.raw===null)throw Error('SETUP_INTENT_MISSING');return{intent:saved.intent,raw:saved.raw};}),[actorId,backend,clubId,run,tournamentId]);
 return{journal,busy,issue,notice,begin,resume};
}
