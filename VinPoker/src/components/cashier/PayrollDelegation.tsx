import {waitForManualPlayerResponse} from "@/lib/floorManualPlayerIntent";
import {useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {z} from 'zod';
import {supabase} from '@/integrations/supabase/client';
import {Button} from '@/components/ui/button';
import {FEATURES} from '@/lib/featureFlags';

const uuid=z.string().uuid();
const capabilities=['approve','pay','void'] as const;
const account=z.object({id:uuid,actor:uuid,name:z.string().nullable(),approve:z.boolean(),pay:z.boolean(),void:z.boolean()});
const response=z.object({club:uuid,actor:uuid,period:uuid.nullable(),owner:z.boolean(),accounts:z.array(account),
  submit:z.boolean(),approve:z.boolean(),pay:z.boolean(),void:z.boolean(),reconcile:z.boolean()});
type Action=typeof capabilities[number];
type Snapshot=z.infer<typeof response>;
type Rpc='set_payroll_delegate_v1'|'payroll_actions_v1';
async function call(name:Rpc,args:Record<string,unknown>){
  const {data,error}=await waitForManualPlayerResponse((supabase as unknown as {rpc:(n:Rpc,p:Record<string,unknown>)=>Promise<{data:unknown;error:unknown}>}).rpc(name,args),10000);
  if(error)throw error;
  return data;
}

export function usePayrollActions(club:string,actor:string|undefined,period:string|null,status:string|null){
  const [snap,setSnap]=useState<{scope:string;value:Snapshot|null}>();
  const [retry,refresh]=useState(0);
  const scope=JSON.stringify([club,actor,period,status,retry]);
  useEffect(()=>{
    if(!FEATURES.payrollDelegation||!actor||!club)return;
    let generation=0;
    const read=async()=>{
      const ticket=++generation;
      if(document.hidden||!navigator.onLine){setSnap(undefined);return}
      try{
        const value=response.parse(await call('payroll_actions_v1',{p_club:club,p_period:period}));
        if(value.club!==club||value.actor!==actor||value.period!==period)throw new Error('payroll_scope');
        if(ticket===generation)setSnap({scope,value});
      }catch{if(ticket===generation)setSnap({scope,value:null})}
    };
    void read();
    const timer=window.setInterval(read,30000);
    document.addEventListener('visibilitychange',read);
    window.addEventListener('online',read);window.addEventListener('offline',read);
    return ()=>{generation++;clearInterval(timer);document.removeEventListener('visibilitychange',read);
      window.removeEventListener('online',read);window.removeEventListener('offline',read)};
  },[scope,club,actor,period]);
  return {rights:snap?.scope===scope?snap.value:undefined,reload:()=>refresh(n=>n+1)};
}

function recipientLabel(row:z.infer<typeof account>, accounts:Snapshot['accounts']) {
  const prefix=row.actor.slice(0,8);
  const suffix=row.actor.slice(-6);
  const similar=accounts.filter(other=>other.actor!==row.actor && other.actor.startsWith(prefix));
  let code=prefix;
  if(similar.length){
    code=similar.some(other=>other.actor.endsWith(suffix)) ? row.actor : prefix+'…'+suffix;
  }
  return [row.name?.trim(),code].filter(Boolean).join(' · ');
}

export function PayrollDelegation({club,actor,clubName}:{club:string;actor:string;clubName?:string}){
  const {t}=useTranslation();
  const {rights,reload}=usePayrollActions(club,actor,null,null);
  const [expanded,setExpanded]=useState(false);
  const [pending,setPending]=useState(false);
  const [error,setError]=useState(false);
  const lock=useRef(false);
  const [review,setReview]=useState<{scope:string;row:z.infer<typeof account>;action:Action}>();
  const scope=JSON.stringify([club,actor]);
  const current=review?.scope===scope && rights?.owner ? rights.accounts.find(row=>
    row.id===review.row.id && row.actor===review.row.actor && row.name===review.row.name &&
    row[review.action]===review.row[review.action]) : undefined;
  useEffect(()=>{if(review&&!current)setReview(undefined)},[review,current]);
  async function change(row:z.infer<typeof account>,action:Action){
    if(lock.current||!rights?.owner||row!==current||action!==review?.action||document.hidden||!navigator.onLine)return;
    lock.current=true;setReview(undefined);setPending(true);setError(false);
    try{
      const ack=await call('set_payroll_delegate_v1',{p_club:club,p_accountant:row.id,p_actor:row.actor,p_action:action,p_enabled:!row[action]});
      if(ack!==true)throw new Error('payroll_grant_unconfirmed');
    }catch{setError(true)}
    finally{lock.current=false;setPending(false);reload()}
  }
  if(rights===null)return <Button variant="outline" onClick={reload}>{t('payAccess.retry')}</Button>;
  if(!rights?.owner)return null;
  return <details open={expanded} onToggle={e=>{setExpanded(e.currentTarget.open);if(!e.currentTarget.open)setReview(undefined)}} className="rounded-lg border border-border bg-card p-3 text-sm">
    <summary className="cursor-pointer font-semibold">{t('payAccess.title')}</summary>
    <p className="mt-2 break-words font-semibold text-primary">{clubName||club}</p>
    <p className="my-2 text-muted-foreground">{t('payAccess.hint')}</p>
    {error&&<p role="alert">{t('payAccess.error')}</p>}
    {!rights.accounts.length&&<p>{t('payAccess.empty')}</p>}
    {rights.accounts.map(row=><fieldset key={row.id} disabled={pending} className="my-2 min-w-0 border-t py-2">
      <legend className="max-w-full font-medium [overflow-wrap:anywhere]">{recipientLabel(row,rights.accounts)}</legend>
      {capabilities.map(action=><label className="flex min-h-11 cursor-pointer items-center gap-3" key={action}>
        <input type="checkbox" className="size-5 shrink-0 accent-primary" checked={row[action]}
          onChange={()=>setReview({scope,row,action})}/>{t('payAccess.'+action)}
      </label>)}
      {review&&current===row&&<div role="group" aria-label={t('payAccess.'+review.action)}
        className="space-y-3 rounded-xl border border-primary/40 bg-primary/5 p-3 [overflow-wrap:anywhere]">
        <div className="text-xs font-medium text-muted-foreground">{clubName||club}</div>
        <div className="font-medium">{recipientLabel(row,rights.accounts)}</div>
        <p className="font-semibold">{t('payAccess.'+review.action)}</p>
        {review.action==='pay'&&<p>{t('payAccess.paymentScope')}</p>}
        <div className="flex flex-wrap gap-2 [&_button]:min-h-11 [&_button]:h-auto [&_button]:whitespace-normal">
          <Button type="button" variant="outline" onClick={()=>setReview(undefined)}>{t('payAccess.cancel')}</Button>
          <Button type="button" onClick={()=>void change(row,review.action)}>
            {t(row[review.action]?'payAccess.revoke':'payAccess.grant')}
          </Button>
        </div>
      </div>}
    </fieldset>)}
  </details>;
}
