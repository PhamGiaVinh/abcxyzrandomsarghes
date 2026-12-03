import {useCallback,useEffect,useRef,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database} from '@/integrations/supabase/types';
import {ticketIntentKey,readTicketIntent,saveTicketIntent,clearTicketIntent,captureTicketIntent,hashTicketCode,readTicketReceipt,applyTicketIntent,type TicketIntent,type TicketView,type BearerChoices,type TicketProof} from './tournamentTicket';
import {useTournamentRead} from './useTournamentRead';

export type TicketFrame={view:TicketView|null;choices:BearerChoices|null;selectedPlayerId:string|null;code:string};
type Journal={raw:string|null;intent:TicketIntent|null;failed:boolean};
type Outcome={intent:TicketIntent;proof:Exclude<TicketProof,{kind:'missing'}>};
type Identity={actorId:string;clubId:string;activeTournamentId:string|null;denied:boolean};
const stamp=(frame:TicketFrame,identity:Identity)=>JSON.stringify([frame.view,frame.choices,frame.selectedPlayerId,identity.activeTournamentId]);
export function useTournamentTicket(client:SupabaseClient<Database>,backend:string,identity:Identity,frame:TicketFrame,onSettled:()=>void,onRetire:()=>void){
 const{actorId,clubId}=identity,key=ticketIntentKey(actorId,backend,clubId),identityRef=useRef(identity),frameRef=useRef(frame),settledRef=useRef(onSettled),retiredRef=useRef(onRetire);
 identityRef.current=identity;frameRef.current=frame;settledRef.current=onSettled;retiredRef.current=onRetire;
 const load=useCallback(():Journal=>{try{return{...readTicketIntent(localStorage,actorId,backend,clubId),failed:false};}catch{return{raw:null,intent:null,failed:true};}},[actorId,backend,clubId]);
 const[journal,setJournal]=useState<Journal>(load),[busy,setBusy]=useState(false),[issue,setIssue]=useState(''),[outcome,setOutcome]=useState<Outcome|null>(null);
 const settled=outcome?.proof.kind==='confirmed'?outcome:null;
 const readSettled=useCallback(async(signal:AbortSignal)=>{
  if(!settled)return null;const proof=await readTicketReceipt(client,settled.intent,signal);
  if(proof.kind!=='confirmed')throw Error('TICKET_CURRENT_RECEIPT_UNAVAILABLE');return proof;
 },[client,settled]);
 const currentReceipt=useTournamentRead('ticket-settled:'+key+':'+(settled?.intent.requestId??'none'),readSettled,settled?2000:60000);
 const displayedOutcome=settled?(currentReceipt.status==='error'?null:currentReceipt.status==='ready'&&currentReceipt.data?{intent:settled.intent,proof:currentReceipt.data}:settled):outcome;
 const alive=useRef(false),generation=useRef(0),flight=useRef<AbortController|null>(null),lastTour=useRef(identity.activeTournamentId);
 const reload=useCallback(()=>{if(alive.current)setJournal(load());},[load]);
 const invalidate=useCallback(()=>{generation.current++;flight.current?.abort();flight.current=null;if(alive.current){setBusy(false);setOutcome(null);}},[]);
 const retire=useCallback(()=>{invalidate();retiredRef.current();},[invalidate]);
 useEffect(()=>{
  alive.current=true;reload();
  const storage=(event:StorageEvent)=>{if(event.key===key||event.key===null){retire();reload();settledRef.current();}};
  const visibility=()=>{retire();reload();if(!document.hidden)settledRef.current();},offline=()=>{retire();reload();};
  window.addEventListener('storage',storage);window.addEventListener('offline',offline);document.addEventListener('visibilitychange',visibility);
  return()=>{alive.current=false;invalidate();window.removeEventListener('storage',storage);window.removeEventListener('offline',offline);document.removeEventListener('visibilitychange',visibility);};
 },[key,reload,retire,invalidate]);
 useEffect(()=>{if(identity.denied)retire();},[identity.denied,retire]);
 useEffect(()=>{if(lastTour.current!==identity.activeTournamentId){lastTour.current=identity.activeTournamentId;invalidate();reload();}},[identity.activeTournamentId,invalidate,reload]);
 const run=useCallback(async(make:()=>Promise<TicketIntent|{intent:TicketIntent;raw:string}>,resume:boolean)=>{
  if(!alive.current||identityRef.current.denied||flight.current||document.hidden||!navigator.onLine)return;
  const controller=new AbortController(),epoch=++generation.current,activeTour=identityRef.current.activeTournamentId;flight.current=controller;setBusy(true);setIssue('');setOutcome(null);
  const current=()=>alive.current&&generation.current===epoch&&!controller.signal.aborted&&identityRef.current.activeTournamentId===activeTour,deadline=setTimeout(()=>controller.abort(),12000);
  try{
   const made=await make();if(!current())return;let intent:TicketIntent,raw:string;
   if('intent'in made){intent=made.intent;raw=made.raw;if(localStorage.getItem(key)!==raw)throw Error('TICKET_INTENT_CHANGED');}
   else{intent=made;raw=await saveTicketIntent(localStorage,navigator.locks,intent,controller.signal);}
   if(!current())return;reload();
   const aborted=new Promise<never>((_,reject)=>controller.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
   const dispatch=async():Promise<TicketProof>=>{
    if(resume){const proof=await readTicketReceipt(client,intent,controller.signal);if(proof.kind!=='missing')return proof;if(!current())throw new DOMException('Aborted','AbortError');}
    const shown=frameRef.current,v=shown.view;
    if(!v||!shown.code)throw Object.assign(Error('TICKET_RESCAN_REQUIRED'),{reason:'rescan_required'});
    if(identityRef.current.activeTournamentId!==intent.payload.targetTournamentId)throw Object.assign(Error('TICKET_TARGET_REQUIRED'),{reason:'target_required'});
    if(v.actorId!==intent.actorId||v.clubId!==intent.clubId||v.ticketId!==intent.payload.ticketId||v.targetTournamentId!==intent.payload.targetTournamentId||v.codeHash!==intent.payload.codeHash||
     v.winnerPlayerId!==intent.expected.winnerPlayerId||v.targetBuyInVnd!==intent.expected.buyInVnd||v.targetFeeVnd!==intent.expected.feeVnd||v.targetEntryPriceVnd!==intent.expected.entryPriceVnd)throw Object.assign(Error('TICKET_RESCAN_CHANGED'),{reason:'rescan_required'});
    return applyTicketIntent(client,intent,shown.code,controller.signal);
   };
   const proof=await Promise.race([dispatch(),aborted]);if(!current())return;if(proof.kind==='missing')throw Error('TICKET_UNCONFIRMED');
   await clearTicketIntent(localStorage,navigator.locks,intent,raw,controller.signal);if(!current())return;reload();setOutcome({intent,proof});retiredRef.current();settledRef.current();
  }catch(error){
   if(alive.current&&generation.current===epoch){
    const saved=load();setJournal(saved);const reason=typeof error==='object'&&error&&'reason'in error?String(error.reason):'';
    setIssue(reason==='rescan_required'?'Quét lại đúng mã vé để tiếp tục yêu cầu đã lưu.':reason==='target_required'?'Chọn đúng giải đích của yêu cầu đã lưu trước khi tiếp tục.':reason==='target_table_required'?'Giải đích chưa có bàn nhận. Nhờ Floor mở bàn rồi tiếp tục yêu cầu đã lưu.':reason==='not_allowed'?'Chưa xác minh được quyền Cashier. Giữ nguyên yêu cầu đã lưu và kiểm tra lại quyền.':saved.intent?'Chưa xác minh được kết quả. Giữ nguyên yêu cầu đã lưu để kiểm tra lại.':'Chưa lưu được yêu cầu hoặc trạng thái đã thay đổi. Hãy kiểm tra lại rồi xác nhận.');
    if(reason==='not_allowed')retiredRef.current();
   }
  }finally{clearTimeout(deadline);controller.abort();if(flight.current===controller)flight.current=null;if(alive.current&&generation.current===epoch)setBusy(false);}
 },[client,key,load,reload]);
 const begin=useCallback(()=>run(async()=>{
  const shown=frameRef.current,who=identityRef.current,scope=stamp(shown,who);
  if(!shown.view||!shown.choices||!shown.selectedPlayerId||shown.view.actorId!==actorId||shown.view.clubId!==clubId)throw Error('TICKET_FRAME_UNAVAILABLE');
  const codeHash=await hashTicketCode(shown.code);
  if(scope!==stamp(frameRef.current,identityRef.current)||frameRef.current.code!==shown.code)throw Error('TICKET_FRAME_CHANGED');
  return captureTicketIntent(shown.view,shown.choices,shown.selectedPlayerId,backend,crypto.randomUUID(),who.activeTournamentId,codeHash);
 },false),[actorId,backend,clubId,run]);
 const resume=useCallback(()=>run(async()=>{const saved=readTicketIntent(localStorage,actorId,backend,clubId);if(!saved.intent||saved.raw===null)throw Error('TICKET_INTENT_MISSING');return{intent:saved.intent,raw:saved.raw};},true),[actorId,backend,clubId,run]);
 return{journal,busy,issue:issue||(settled&&currentReceipt.status==='error'?'Chưa cập nhật được chứng từ hiện tại. Kiểm tra lại kết nối và quyền.':''),outcome:displayedOutcome,begin,resume,retire};
}
