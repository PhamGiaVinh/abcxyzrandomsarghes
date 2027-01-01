import {useCallback,useEffect,useRef,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database} from '@/integrations/supabase/types';
import type {TournamentPlayContext} from './tournamentReads';
import {claimRunner,renewRunner,type RunnerClaim,type RunnerRenew,type RunnerPage} from './runnerControl';

export function ownsRunnerLease(context:TournamentPlayContext|null,page:RunnerPage,actorId:string):boolean{
 const lease=context?.tournament.lease;
 return !!context?.tournament.operator&&['running','paused'].includes(context.tournament.phase)&&!!lease?.current&&lease.actorId===actorId&&lease.sessionId===page.id&&Date.parse(lease.expiresAt)>Date.now();
}
const message=(code?:string)=>code==='42501'?'Không còn quyền điều khiển bàn.':code==='PT409'?'Phiên điều khiển đã thay đổi hoặc hết hạn. Hãy lấy quyền lại.':code==='22023'?'Yêu cầu không khớp với chứng từ đã lưu. Giữ nguyên yêu cầu để kiểm tra.':code==='55006'?'Bàn đang có phiên điều khiển khác. Cần lý do tiếp quản.':'Chưa xác minh được kết quả. Giữ nguyên yêu cầu và kiểm tra lại.';
export function useRunnerControl(client:SupabaseClient<Database>,context:TournamentPlayContext|null,page:RunnerPage,actorId:string,tableId:string,refresh:()=>void){
 const contextRef=useRef(context);contextRef.current=context;
 const alive=useRef(false),generation=useRef(0),flight=useRef<AbortController|null>(null);
 const [busy,setBusy]=useState(false),[issue,setIssue]=useState(''),[confirmation,setConfirmation]=useState('');
 const run=useCallback(async(intent:RunnerClaim|RunnerRenew)=>{
  if(!alive.current||document.hidden||flight.current)return;
  const controller=new AbortController(),epoch=++generation.current;flight.current=controller;setBusy(true);setIssue('');
  const deadline=setTimeout(()=>controller.abort(),12000);
  try{
   const aborted=new Promise<never>((_,reject)=>controller.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
   const receipt=await Promise.race([intent.kind==='claim'?claimRunner(client,intent,controller.signal):renewRunner(client,intent,controller.signal),aborted]);
   if(!alive.current||epoch!==generation.current)return;
   if(intent.kind==='claim'&&page.pendingClaim===intent){page.pendingClaim=null;if(receipt.current)page.pendingRenew=null;}
   if(intent.kind==='renew'&&page.pendingRenew===intent)page.pendingRenew=null;
   page.paused=!receipt.current;
   setConfirmation(receipt.current?(intent.kind==='claim'?'Đã xác minh quyền điều khiển.':'Đã gia hạn quyền điều khiển.'):'Đã xác minh phiên cũ; phiên này không còn quyền điều khiển.');
   if(intent.kind==='claim'||!receipt.current)refresh();
  }catch(error){
   if(!alive.current||epoch!==generation.current)return;
   const code=typeof error==='object'&&error&&'code'in error?String(error.code):undefined;
   if(code==='42501'||code==='PT409'||code==='22023')page.paused=true;
   if(code==='PT409'){if(intent.kind==='claim'&&page.pendingClaim===intent)page.pendingClaim=null;if(intent.kind==='renew'&&page.pendingRenew===intent)page.pendingRenew=null;}
   setIssue(message(code));setConfirmation('');refresh();
  }finally{clearTimeout(deadline);controller.abort();if(flight.current===controller)flight.current=null;if(alive.current&&epoch===generation.current)setBusy(false);}
 },[client,page,refresh]);
 const claim=useCallback(async(reason:string='')=>{
  const c=contextRef.current;
  if(!c?.tournament.operator||c.actorId!==actorId||c.tableId!==tableId||!['running','paused'].includes(c.tournament.phase)||document.hidden||flight.current)return;
  if(!page.pendingClaim){
   const other=c.tournament.lease?.current&&!ownsRunnerLease(c,page,actorId);
   if(other&&reason.trim().length<5){setIssue('Nhập lý do tiếp quản ít nhất 5 ký tự.');return;}
   page.pendingClaim={kind:'claim',actorId,tableId,sessionId:page.id,runtimeEpoch:c.tournament.runtimeEpoch,tableEpoch:c.tournament.tableEpoch,expectedLeaseEpoch:c.tournament.lease?.leaseEpoch??null,takeoverReason:reason.trim()||null,requestId:crypto.randomUUID()};
  }
  const pending=page.pendingClaim;
  if(pending.actorId!==actorId||pending.tableId!==tableId||pending.sessionId!==page.id){setIssue('Yêu cầu thuộc phiên trang khác. Hãy kiểm tra lại bàn.');return;}
  await run(pending);
 },[actorId,tableId,page,run]);
 useEffect(()=>{
  alive.current=true;
  const tick=()=>{
   const c=contextRef.current;
   if(document.hidden||flight.current||page.paused||page.pendingClaim||!ownsRunnerLease(c,page,actorId))return;
   const lease=c.tournament.lease;
   const pending=page.pendingRenew??{kind:'renew' as const,actorId,tableId,sessionId:page.id,runtimeEpoch:c.tournament.runtimeEpoch,tableEpoch:c.tournament.tableEpoch,leaseEpoch:lease.leaseEpoch,requestId:crypto.randomUUID()};
   if(pending.actorId!==actorId||pending.tableId!==tableId||pending.sessionId!==page.id||pending.runtimeEpoch!==c.tournament.runtimeEpoch||pending.tableEpoch!==c.tournament.tableEpoch||pending.leaseEpoch!==lease.leaseEpoch){page.paused=true;setIssue('Phiên đã thay đổi. Hãy xác minh quyền điều khiển lại.');return;}
   page.pendingRenew=pending;void run(pending);
  };
  const timer=setInterval(tick,5000);
  const retire=()=>{generation.current++;flight.current?.abort();flight.current=null;};
  const visibility=()=>{if(document.hidden){retire();setBusy(false);}else refresh();};
  document.addEventListener('visibilitychange',visibility);
  return()=>{alive.current=false;retire();clearInterval(timer);document.removeEventListener('visibilitychange',visibility);};
 },[actorId,tableId,page,run,refresh]);
 return {busy,issue,confirmation,claim,pendingClaim:page.pendingClaim,owned:ownsRunnerLease(context,page,actorId)&&!page.paused&&!page.pendingClaim};
}
