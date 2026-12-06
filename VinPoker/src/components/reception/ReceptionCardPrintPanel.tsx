import {useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {supabase} from '@/integrations/supabase/client';
import {type CardIssuanceReceipt} from '@/lib/memberCardIssuance';
import {loadBackCfg,loadDesignCfg,type BackCfg,type DesignCfg} from '@/lib/memberCardPresentation';
import {observeTrackerContextRead} from '@/lib/tournament/observeTrackerContextRead';
import MemberCardPreview,{type CardData} from '@/components/cashier/MemberCardPreview';
import MemberCardBackPreview from '@/components/cashier/MemberCardBackPreview';
import CustomCardImage from '@/components/cashier/CustomMemberCardImage';
import {Button} from '@/components/ui/button';
import {isReceptionMemberProfile,type ReceptionMemberProfile as Profile} from './receptionProfileContract';

type Props={receipt:CardIssuanceReceipt;readCurrent:()=>Promise<Profile>;onCurrent:(p:Profile)=>void;onError:(cause:unknown)=>void;onBusy?:(busy:boolean)=>void};
type PrintData={front:CardData;back:BackCfg;design:DesignCfg};
const printIntentEvent='vinpoker-reception-card-print-intent';
/** Both reception creation and existing-guest issuance use the same current-state print gate. */
export default function ReceptionCardPrintPanel({receipt,readCurrent,onCurrent,onError,onBusy}:Props){
 const {t}=useTranslation(),tr=(k:string)=>t('receptionCreate.'+k);
 const [busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null),[data,setData]=useState<PrintData|null>(null),[scale,setScale]=useState(1);
 const mounted=useRef(true),working=useRef(false),root=useRef<HTMLDivElement>(null),preview=useRef<HTMLDivElement>(null);
 const owner=useRef(Symbol()),generation=useRef(0);
 useEffect(()=>{mounted.current=true;const changed=(event:Event)=>{if((event as CustomEvent).detail!==owner.current){generation.current++;setData(null);}};window.addEventListener(printIntentEvent,changed);return()=>{mounted.current=false;generation.current++;window.removeEventListener(printIntentEvent,changed);};},[]);
 useEffect(()=>{onBusy?.(busy);return()=>onBusy?.(false);},[busy,onBusy]);
 useEffect(()=>{const node=preview.current;if(!node||typeof ResizeObserver==='undefined')return;const measure=()=>setScale(Math.min(1,node.clientWidth/(85.6*96/25.4)));measure();const observer=new ResizeObserver(measure);observer.observe(node);return()=>observer.disconnect();},[data]);
 const current=async()=>{const p=await readCurrent();if(!isReceptionMemberProfile(p,receipt.club_id,receipt.member.id))throw Error('invalid current profile');return p;};
 const matches=(p:Profile)=>p.member_card_id===receipt.member.member_card_id&&p.full_name===receipt.member.full_name&&p.player_user_id===receipt.member.player_user_id;
 const print=async()=>{
  if(working.current)return;working.current=true;setBusy(true);setError(null);const attempt=++generation.current;
  window.dispatchEvent(new CustomEvent(printIntentEvent,{detail:owner.current}));
  const active=()=>mounted.current&&generation.current===attempt;
  try{
   const p=await current();if(!active())return;onCurrent(p);if(!matches(p)){setError('changed');setData(null);return;}
   const {data:club,error:readError}=await observeTrackerContextRead(supabase.from('clubs').select('id,name,cover_url,address').eq('id',receipt.club_id).maybeSingle());
   if(!active())return;if(readError||!club||club.id!==receipt.club_id||typeof club.name!=='string'||!club.name||!['cover_url','address'].every(k=>club[k as keyof typeof club]===null||typeof club[k as keyof typeof club]==='string'))throw Error('club presentation unavailable');
   const back=loadBackCfg(receipt.club_id,club.address),design=loadDesignCfg(receipt.club_id);
   if(!back||typeof back.rules!=='string'||typeof back.hotline!=='string'||typeof back.address!=='string'||!design||!['frontUrl','backUrl'].every(k=>design[k as keyof DesignCfg]==null||typeof design[k as keyof DesignCfg]==='string'))throw Error('invalid card presentation');
   setData({front:{clubName:club.name,clubLogoUrl:club.cover_url,fullName:p.full_name!,memberCardId:p.member_card_id,reissueCode:receipt.reissue_code,issuedAt:new Date(receipt.created_at)},back,design});
   await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));if(!active())return;
   await observeTrackerContextRead(Promise.all(Array.from(root.current?.querySelectorAll('img')??[]).map(img=>img.decode())));
   const latest=await current();if(!active())return;onCurrent(latest);if(!matches(latest)){setError('changed');setData(null);return;}window.print();
  }catch(cause){if(active()){setError('printError');setData(null);onError(cause);}}
  finally{working.current=false;if(mounted.current)setBusy(false);}
 };
 const front=data&&(data.design.frontUrl?<CustomCardImage url={data.design.frontUrl} label={tr('front')}/>:<MemberCardPreview data={data.front}/>);
 const back=data&&(data.design.backUrl?<CustomCardImage url={data.design.backUrl} label={tr('back')}/>:<MemberCardBackPreview data={{clubName:data.front.clubName,clubLogoUrl:data.front.clubLogoUrl,rules:data.back.rules.split('\n'),hotline:data.back.hotline,address:data.back.address}}/>);
 return <>
  <div className="no-print space-y-2"><Button type="button" disabled={busy} onClick={()=>void print()}>{tr('print')}</Button>{error&&<p role="alert" className="text-sm text-destructive">{tr(error)}</p>}
   {data&&<div ref={preview} data-card-preview className="min-w-0 max-w-full overflow-x-auto"><div className="space-y-3" style={{zoom:scale}}>{front}{back}</div></div>}
  </div>
  {data&&<div ref={root} style={{margin:0}} className="card-print-only fixed inset-0 z-[9999] hidden bg-white"><div className="card-print-page">{front}</div><div className="card-print-page">{back}</div></div>}
 </>;
}
