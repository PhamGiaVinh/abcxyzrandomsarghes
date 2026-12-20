import {useCallback,useEffect,useRef,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database} from '@/integrations/supabase/types';
import type {ActionType} from './types';
import type {TournamentFrame} from './tournamentFrame';
import {intentKey,readTournamentIntent,saveTournamentIntent,clearTournamentIntent,type TournamentIntent} from './tournamentIntent';
import {captureTournamentStart,captureTournamentAction,submitTournamentIntent,resolveTournamentAction,resolveTournamentStart,tournamentLegalScope,type GameResult} from './tournamentGame';

type Journal={raw:string|null;intent:TournamentIntent|null;failed:boolean};
const waiting:Record<string,string>={runner_required:'Hãy lấy quyền điều khiển bàn để tiếp tục yêu cầu mở ván.',blind_placement_required:'Cần xác nhận vị trí blinds trước khi mở ván.',clock_not_running:'Đồng hồ giải chưa chạy.',arrival_not_confirmed:'Cần xác nhận người chơi đã nhận ghế.',result_required:'Cần hoàn tất kết quả giải.',round_not_open:'Vòng chơi chưa mở.',not_ready:'Bàn chưa sẵn sàng mở ván.'};
export function useTournamentGame(client:SupabaseClient<Database>,frame:TournamentFrame|null,backend:string,pageId:string,refresh:()=>void,identity?:{actorId:string;tableId:string;denied:boolean}){
 const actorId=identity?.actorId??frame?.context.actorId,tableId=identity?.tableId??frame?.context.tableId,key=intentKey(actorId,backend,tableId),denied=identity?.denied??false;
 const frameRef=useRef(frame);frameRef.current=frame;
 const load=useCallback(():Journal=>{try{return {...readTournamentIntent(localStorage,actorId,backend,tableId),failed:false};}catch{return{raw:null,intent:null,failed:true};}},[actorId,backend,tableId]);
 const [journal,setJournal]=useState<Journal>(load),[busy,setBusy]=useState(false),[issue,setIssue]=useState(''),[notice,setNotice]=useState('');
 const alive=useRef(false),generation=useRef(0),flight=useRef<AbortController|null>(null);
 const reload=useCallback(()=>{if(alive.current)setJournal(load());},[load]);
 useEffect(()=>{
  alive.current=true;reload();
  const retire=()=>{generation.current++;flight.current?.abort();flight.current=null;};
  const storage=(event:StorageEvent)=>{if(event.key===key||event.key===null){reload();refresh();}};
  const visibility=()=>{if(document.hidden){retire();setBusy(false);}else{reload();refresh();}};
  const offline=()=>{retire();setBusy(false);};
  window.addEventListener('storage',storage);window.addEventListener('offline',offline);document.addEventListener('visibilitychange',visibility);
  return()=>{alive.current=false;retire();window.removeEventListener('storage',storage);window.removeEventListener('offline',offline);document.removeEventListener('visibilitychange',visibility);};
 },[key,reload,refresh]);
 useEffect(()=>{if(denied){generation.current++;flight.current?.abort();flight.current=null;setBusy(false);}},[denied]);
 const run=useCallback(async(make:()=>TournamentIntent|{intent:TournamentIntent;raw:string},resume:boolean)=>{
  if(!alive.current||flight.current||document.hidden||!navigator.onLine)return;
  const controller=new AbortController(),epoch=++generation.current;flight.current=controller;setBusy(true);setIssue('');setNotice('');
  const current=()=>alive.current&&generation.current===epoch&&!controller.signal.aborted;
  const deadline=setTimeout(()=>controller.abort(),12000);
  try{
   const made=make();let intent:TournamentIntent,raw:string;
   if('intent'in made){intent=made.intent;raw=made.raw;if(localStorage.getItem(key)!==raw)throw Error('TOURNAMENT_INTENT_CHANGED');}
   else{intent=made;raw=await saveTournamentIntent(localStorage,navigator.locks,intent,controller.signal);}
   if(!current())return;reload();
   const aborted=new Promise<never>((_,reject)=>controller.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
   const dispatch=async():Promise<GameResult>=>{
    if(resume){
     const proof=intent.kind==='action'?await resolveTournamentAction(client,intent,controller.signal):await resolveTournamentStart(client,intent,controller.signal);
     if(proof.kind!=='missing'&&proof.kind!=='pending')return proof;
     if(!current())throw new DOMException('Aborted','AbortError');
    }
    if(!frameRef.current)return {kind:'waiting',code:'frame_required'};
    try{return await submitTournamentIntent(client,intent,frameRef.current,pageId,controller.signal);}
    catch{
     if(intent.kind==='action'&&current())return resolveTournamentAction(client,intent,controller.signal);
     throw Error('TOURNAMENT_GAME_UNCONFIRMED');
    }
   };
   const result=await Promise.race([dispatch(),aborted]);if(!current())return;
   if(result.kind==='confirmed'||result.kind==='not_applied'){
    await clearTournamentIntent(localStorage,navigator.locks,intent,raw,controller.signal);if(!current())return;
    reload();setNotice(result.kind==='confirmed'?'Đã xác minh kết quả yêu cầu.':'Trạng thái đã đổi; yêu cầu cũ chưa được ghi. Hãy chọn lại theo trạng thái mới.');refresh();
   }else if(result.kind==='waiting')setIssue(waiting[result.code]??'Bàn chưa sẵn sàng. Giữ nguyên yêu cầu để tiếp tục.');
   else if(result.kind==='rejected')setIssue(result.code==='not_allowed'?'Chưa xác minh được quyền xử lý yêu cầu. Giữ nguyên yêu cầu để kiểm tra.':'Chưa xác minh được kết quả. Giữ nguyên yêu cầu và kiểm tra lại.');
   else setIssue('Chưa có chứng từ kết quả. Giữ nguyên yêu cầu để tiếp tục kiểm tra.');
  }catch{
   if(alive.current&&epoch===generation.current){reload();setIssue('Chưa xác minh được kết quả. Yêu cầu đã lưu sẽ được giữ nguyên; hãy kiểm tra lại.');}
  }finally{clearTimeout(deadline);controller.abort();if(flight.current===controller)flight.current=null;if(alive.current&&epoch===generation.current)setBusy(false);}
 },[client,key,pageId,refresh,reload]);
 const start=useCallback(()=>run(()=>{if(!frameRef.current)throw Error('TOURNAMENT_GAME_FRAME_UNAVAILABLE');return captureTournamentStart(frameRef.current,actorId,backend,crypto.randomUUID());},false),[actorId,backend,run]);
 const action=useCallback((value:{type:ActionType;amount?:string},shownScope:string)=>run(()=>{
  if(shownScope==='none'||shownScope!==tournamentLegalScope(frameRef.current))throw Error('TOURNAMENT_ACTION_FRAME_CHANGED');
  return captureTournamentAction(frameRef.current,actorId,backend,crypto.randomUUID(),value);
 },false),[actorId,backend,run]);
 const resume=useCallback(()=>run(()=>{
  const saved=readTournamentIntent(localStorage,actorId,backend,tableId);
  if(!saved.intent||saved.raw===null)throw Error('TOURNAMENT_INTENT_MISSING');
  return {intent:saved.intent,raw:saved.raw};
 },true),[actorId,backend,tableId,run]);
 return {journal,busy,issue,notice,start,action,resume};
}
