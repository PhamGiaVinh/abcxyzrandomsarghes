import {useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {Button} from '@/components/ui/button';
import {supabase} from '@/integrations/supabase/client';
import {formatVND} from '@/lib/format';
import {waitForManualPlayerResponse} from '@/lib/floorManualPlayerIntent';
import {buyinIntentReceipt,type BuyinIntentReceipt} from './buyinIntentContract';
import {fetchBuyinReceipt,type BuyinReceiptSnapshot} from './seat/buyinReceipt';
import type {TournamentRegistrationState} from '@/hooks/useTournamentRegistrationGate';
import {BuyinFundingSummary} from './BuyinFundingSummary';

type Props={initial:BuyinIntentReceipt;playerId:string;tournamentId:string;
 registrationState?:TournamentRegistrationState;onRegistrationRefresh?:()=>void;
 onClose:()=>void;onConfirmed:(receipt:BuyinReceiptSnapshot)=>void};

/** A quote is not a registration, payment, discount promise or seat receipt. */
export function BuyinIntentPanel({initial,playerId,tournamentId,registrationState='loading',onRegistrationRefresh,onClose,onConfirmed}:Props){
 const {t}=useTranslation();
 const [receipt,setReceipt]=useState(initial),[busy,setBusy]=useState(false),[error,setError]=useState(false);
 const [verified,setVerified]=useState(true),[now,setNow]=useState(Date.now());
 const mounted=useRef(false),pending=useRef(false),readPending=useRef(false),generation=useRef(0);
 const acceptRequest=useRef<string>(),cancelRequest=useRef<string>();
 const close=useRef(onClose),confirmed=useRef(onConfirmed);close.current=onClose;confirmed.current=onConfirmed;
 const notified=useRef(false),identity=useRef({playerId,tournamentId,intentId:initial.intent_id});
 // Invalidate pending work synchronously on a changed actor/tour, before effects run.
 if(identity.current.playerId!==playerId||identity.current.tournamentId!==tournamentId||identity.current.intentId!==initial.intent_id){
  identity.current={playerId,tournamentId,intentId:initial.intent_id};generation.current++;
 }
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;generation.current++;};},[]);
 const checked=(data:unknown)=>{
  const result=buyinIntentReceipt.safeParse(data);
  if(!result.success||result.data.player_id!==playerId||result.data.tournament_id!==tournamentId
   ||result.data.intent_id!==initial.intent_id||result.data.club_id!==initial.club_id
   ||result.data.quote_hash!==initial.quote_hash||JSON.stringify(result.data.quote)!==JSON.stringify(initial.quote))throw Error('unverified');
  return result.data;
 };
 const current=(version:number)=>mounted.current&&version===generation.current;
 const read=async()=>{
  if(pending.current||readPending.current)return;
  readPending.current=true;const version=generation.current;
  try{
   const {data,error:readError}=await waitForManualPlayerResponse(supabase.rpc('cashier_get_buyin_intent_v2' as never,{p_intent_id:initial.intent_id} as never));
   if(!current(version))return;if(readError)throw readError;
   const next=checked(data);setReceipt(next);setVerified(true);setError(false);setNow(Date.now());
   if(next.registration_id){
    const seat=await fetchBuyinReceipt({registrationId:next.registration_id});
    if(!current(version)||!seat||seat.registration_id!==next.registration_id||seat.status!=='confirmed'||!seat.receipt_code)return;
    if(!notified.current){notified.current=true;confirmed.current(seat);}
   }
  }catch{if(current(version)){setVerified(false);setError(true);}}
  finally{readPending.current=false;}
 };
 useEffect(()=>{
  const timer=window.setInterval(()=>{setNow(Date.now());void read();},10000);
  return()=>window.clearInterval(timer);
 },[initial.intent_id,playerId,tournamentId]);

 const command=async(kind:'accept'|'cancel')=>{
  if(pending.current)return;
  pending.current=true;generation.current++;const version=generation.current;setBusy(true);setError(false);
  const request=kind==='accept'?acceptRequest:cancelRequest;
  try{
   request.current??=crypto.randomUUID();
   const name=kind==='accept'?'cashier_accept_buyin_quote_v2':'cashier_cancel_unfunded_intent_v2';
   const args={p_intent_id:initial.intent_id,p_request_id:request.current,...(kind==='accept'?{p_quote_hash:initial.quote_hash}:{})};
   const {data,error:commandError}=await waitForManualPlayerResponse(supabase.rpc(name as never,args as never));
   if(!current(version))return;if(commandError)throw commandError;
   const next=checked(data);
   if(kind==='accept'&&!next.accepted||kind==='cancel'&&next.status!=='cancelled')throw Error('unverified');
   setReceipt(next);setVerified(true);setNow(Date.now());
   if(kind==='cancel')close.current();
  }catch{if(current(version)){setVerified(false);setError(true);}}
  finally{pending.current=false;if(current(version))setBusy(false);}
 };
 const expired=Date.parse(receipt.expires_at)<=now;
 const canPay=registrationState==='open'&&verified&&receipt.accepted&&!expired&&['open','funding'].includes(receipt.status);
 const funded=receipt.received>0||receipt.admission_state==='committed';
 const bindingValid=receipt.player_id===playerId&&receipt.tournament_id===tournamentId&&receipt.intent_id===initial.intent_id;
 if(!bindingValid)return <p role="alert">{t('tournamentRegister.quoteUnverified')}</p>;
 return <div className="space-y-4" aria-busy={busy}>
  <div className="rounded-xl border border-border bg-card p-4 space-y-3 text-sm">
   <h3 className="font-semibold">{t('tournamentRegister.quoteTitle')}</h3>
   <div className="flex justify-between gap-3"><span>{t('tournamentRegister.quoteCeiling')}</span><strong className="font-mono tabular-nums">{formatVND(receipt.quote.maximum_total)}</strong></div>
   <div className="flex justify-between gap-3"><span>{t('tournamentRegister.quoteDiscounted')}</span><span className="font-mono tabular-nums">{formatVND(receipt.quote.discounted_total)}</span></div>
   <p className="text-xs text-muted-foreground">{t('tournamentRegister.quoteDiscountRule')}</p>
  </div>
  {verified&&funded&&<BuyinFundingSummary funding={receipt}/>}
  {error&&<p role="alert" className="text-sm text-destructive">{t('tournamentRegister.quoteUnverified')}</p>}
  {registrationState!=='open'&&<div role="status" className="rounded-xl border border-border p-3 text-sm space-y-2">
   <p>{t(registrationState==='closed'?'tournamentRegister.quoteRegistrationClosed':'tournamentRegister.quoteRegistrationUnverified')}</p>
   <p className="font-mono break-all">{receipt.reference_code}</p>
  </div>}
  {(expired||receipt.status==='needs_review')&&<p role="status" className="text-sm">{t('tournamentRegister.quoteNeedsReview')}</p>}
  {verified&&registrationState==='open'&&receipt.accepted&&receipt.admission_state==='not_committed'
   &&((expired&&['open','funding'].includes(receipt.status))||receipt.status==='needs_review')&&(
    <div className="rounded-xl border border-border p-3 text-sm">
     <p>{t('tournamentRegister.quoteReviewReference')}</p>
     <p className="font-mono break-all">{receipt.reference_code}</p>
    </div>
  )}
  {receipt.status==='cancelled'&&<p role="status">{t('tournamentRegister.cancelled')}</p>}
  {receipt.admission_state==='committed'&&<div role="status" className="rounded-xl border border-success/40 p-3 space-y-2 text-sm">
   <p>{t(receipt.refunded_amount>0?'tournamentRegister.quoteRefunded':'tournamentRegister.paidWaitingSeat')}</p>
   <p>{t('tournamentRegister.quoteApplied')}: <strong>{formatVND(receipt.net_applied)}</strong></p>
   {receipt.unallocated>0&&<p>{t('tournamentRegister.quoteUnallocated')}: {formatVND(receipt.unallocated)}</p>}
  </div>}
  {registrationState==='open'&&!receipt.accepted&&!expired&&receipt.status==='open'&&<Button className="w-full" disabled={busy} onClick={()=>void command('accept')}>{t('tournamentRegister.acceptQuote')}</Button>}
  {canPay&&<div role="status" className="rounded-xl border border-primary/30 p-3 space-y-2 text-sm">
   <p>{t(receipt.received>0?'tournamentRegister.quoteCheckCashier':'tournamentRegister.quoteCounterPayment')}</p>
   <p className="font-mono font-semibold break-all">{receipt.reference_code}</p>
   {receipt.received>0&&<p>{t('tournamentRegister.quoteReceived')}: {formatVND(receipt.received)}</p>}
   {receipt.received>0&&receipt.net_received<receipt.quote.maximum_total&&<p>
    {t('tournamentRegister.quoteAdditionalLimit')}: <strong>{formatVND(receipt.quote.maximum_total-receipt.net_received)}</strong>
   </p>}
  </div>}
  {funded&&<p className="text-xs text-muted-foreground">{t('tournamentRegister.fundedQuoteCashier')}</p>}
  <div className="flex flex-wrap gap-2">
   {!funded&&receipt.status!=='cancelled'&&<Button variant="outline" disabled={busy} onClick={()=>void command('cancel')}>{t('tournamentRegister.cancelQuote')}</Button>}
   <Button variant="outline" disabled={busy} onClick={()=>{onRegistrationRefresh?.();void read();}}>{t('tournamentRegister.refreshQuote')}</Button>
  </div>
 </div>;
}
