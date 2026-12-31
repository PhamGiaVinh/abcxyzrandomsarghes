import {useEffect,useId,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {z} from 'zod';
import {supabase} from '@/integrations/supabase/client';
import {Button} from '@/components/ui/button';
import {formatVND} from '@/lib/format';
import {financeBusinessToday} from '@/lib/financeSummaryRead';

const id=z.string().uuid();
const amount=z.number().int().nonnegative().safe();
const timestamp=z.string().datetime({offset:true});
const receipt=z.object({id,amount:amount.positive(),paidAt:timestamp});
const voucher=z.object({id,amount:amount.positive(),reference:z.string().min(1),actor:id,matchedAt:timestamp,voided:z.boolean()});
const report=z.object({
  club:id,actor:id,from:timestamp,to:timestamp,canMatch:z.boolean(),
  vault:amount,separate:amount,matched:amount,outstanding:amount,unclassified:amount,
  legacy:z.array(receipt),pending:z.array(receipt),vouchers:z.array(voucher),
}).refine(r=>r.unclassified===r.legacy.length&&r.vault===r.outstanding+r.matched
  &&r.outstanding===r.pending.reduce((n,p)=>n+p.amount,0)
  &&r.matched===r.vouchers.reduce((n,p)=>p.voided?n:n+p.amount,0)
  &&new Set([...r.pending,...r.vouchers].map(row=>row.id)).size===r.pending.length+r.vouchers.length);
async function query(name:'pt_cash_report_v1'|'pt_cash_match_v1',args:Record<string,unknown>){
  const {data,error}=await (supabase as unknown as {rpc:(n:string,args:Record<string,unknown>)=>Promise<{data:unknown;error:unknown}>}).rpc(name,args);
  if(error)throw error;
  return data;
}

type Props={club:string;actor:string;month?:string};
export function PtCashSources({club,actor,month}:Props){
  const {t}=useTranslation();
  const [period,select]=useState(()=>financeBusinessToday().slice(0,7));
  const value=month??period;
  return <section className="min-w-0 space-y-2 rounded-xl border bg-card p-3 [overflow-wrap:anywhere] sm:p-4">
    <h3 className="font-semibold">{t('ptCash.title')}</h3>
    {!month&&<input aria-label={t('ptCash.month')} type="month" min="2000-01" max="9998-12" value={value}
      className="min-h-11 min-w-0 max-w-full rounded-lg border bg-background px-3 py-2" onChange={e=>select(e.target.value)}/>}
    {/^[2-9]\d{3}-(0[1-9]|1[0-2])$/.test(value)&&<Ledger key={[club,actor,value].join(':')} club={club} actor={actor} period={value} interactive={!month}/>}
  </section>;
}
function Ledger({club,actor,period,interactive}:Props&{period:string;interactive:boolean}){
  const {t,i18n}=useTranslation();
  const [data,setData]=useState<z.infer<typeof report>>();
  const [error,setError]=useState(false);
  const [unknown,setUnknown]=useState(false);
  const errorId=useId();
  const [invalid,setInvalid]=useState<{receipt:string;field:'reference'|'amount'}>();
  const [busy,setBusy]=useState(false);
  const [revision,reload]=useState(0);
  const lock=useRef(false);
  const start=period+'-01T00:00:00+07:00';
  const [year,month]=period.split('-').map(Number);
  const end=new Date(Date.UTC(year,month,1,-7)).toISOString();
  const date=(v:string)=>new Date(v).toLocaleString(i18n.language,{timeZone:'Asia/Ho_Chi_Minh'});
  useEffect(()=>{
    let generation=0;
    const load=async()=>{
      const call=++generation;
      if(document.hidden||!navigator.onLine){setData(undefined);setError(!navigator.onLine);return}
      try{
        const r=report.parse(await query('pt_cash_report_v1',{p_club:club,p_from:start,p_to:end}));
        if(r.club!==club||r.actor!==actor||Date.parse(r.from)!==Date.parse(start)||Date.parse(r.to)!==Date.parse(end))throw new Error('scope');
        if(generation===call){setData(r);setError(false)}
      }catch{if(generation===call){setError(true);setData(undefined)}}
    };
    void load();
    document.addEventListener('visibilitychange',load);
    window.addEventListener('online',load);window.addEventListener('offline',load);
    return ()=>{generation++;document.removeEventListener('visibilitychange',load);window.removeEventListener('online',load);window.removeEventListener('offline',load)};
  },[club,actor,start,end,revision]);
  async function match(row:z.infer<typeof receipt>,form:HTMLFormElement){
    if(lock.current||!interactive||!data?.canMatch)return;
    const values=new FormData(form);
    const reference=String(values.get('reference')).trim();
    if(!reference||String(row.amount)!==values.get('amount')){
      const field=reference?'amount':'reference';
      setInvalid({receipt:row.id,field});
      const input=form.elements.namedItem(field);
      if(input instanceof HTMLInputElement)input.focus();
      return;
    }
    setInvalid(undefined);
    lock.current=true;setBusy(true);setUnknown(false);
    try{
      const result=await query('pt_cash_match_v1',{p_club:club,p_receipt:row.id,p_amount:row.amount,p_reference:reference});
      z.object({receipt:z.literal(row.id),club:z.literal(club),actor:z.literal(actor),reference:z.literal(reference),amount:z.literal(row.amount)}).parse(result);
    }catch{setUnknown(true)}
    finally{lock.current=false;setBusy(false);setData(undefined);reload(n=>n+1)}
  }
  return <>
    {unknown&&<p role="alert">{t('ptCash.unknown')}</p>}
    {error?<p role="alert">{t('ptCash.error')}</p>:!data?<p role="status">{t('ptCash.loading')}</p>:<>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.25rem),1fr))] gap-3 sm:grid-cols-2">
        {(['vault','separate','matched','outstanding'] as const).map(key=><div className="min-w-0" key={key}>
          <dt className="text-xs text-muted-foreground">{t('ptCash.'+key)}</dt>
          <dd className="text-base font-semibold tabular-nums [overflow-wrap:anywhere] sm:text-lg">{formatVND(data[key])}</dd>
        </div>)}
      </dl>
      {data.unclassified>0&&<details className="text-sm text-warning"><summary className="min-h-11 cursor-pointer py-3">{t('ptCash.legacy')} · {data.unclassified}</summary>
        {data.legacy.map(row=><p key={row.id} className="break-all border-t py-2">{date(row.paidAt)} · {formatVND(row.amount)} · {row.id}</p>)}
      </details>}
      {data.pending.map(row=><details key={row.id} className="border-t text-sm">
        <summary className="min-h-11 cursor-pointer py-3">{formatVND(row.amount)} · {date(row.paidAt)}</summary>
        <p className="my-2 break-all font-mono text-xs">{row.id}</p>
        {interactive&&data.canMatch&&<form className="grid min-w-0 gap-2" onSubmit={e=>{e.preventDefault();void match(row,e.currentTarget)}}>
          <p>{t('ptCash.hint')}</p>
          <input aria-invalid={invalid?.receipt===row.id&&invalid.field==='reference'}
            aria-describedby={invalid?.receipt===row.id&&invalid.field==='reference'?errorId:undefined}
            onChange={()=>{if(invalid?.receipt===row.id&&invalid.field==='reference')setInvalid(undefined)}}
            className="min-w-0 rounded-lg border bg-background p-2 text-base" required name="reference" maxLength={100} aria-label={t('ptCash.ref')} placeholder={t('ptCash.ref')}/>
          <input aria-invalid={invalid?.receipt===row.id&&invalid.field==='amount'}
            aria-describedby={invalid?.receipt===row.id&&invalid.field==='amount'?errorId:undefined}
            onChange={()=>{if(invalid?.receipt===row.id&&invalid.field==='amount')setInvalid(undefined)}}
            className="min-w-0 rounded-lg border bg-background p-2 text-base" name="amount" inputMode="numeric" required pattern="[0-9]+" aria-label={t('ptCash.actual')} placeholder={t('ptCash.actual')}/>
          {invalid?.receipt===row.id&&<p role="alert" id={errorId} className="text-sm font-medium text-warning">
            {invalid.field==='reference'?t('ptCash.missingReference'):t('ptCash.amountMismatch')}
          </p>}
          <Button className="h-auto min-h-11 max-w-full whitespace-normal" disabled={busy} type="submit">{t('ptCash.match')}</Button>
        </form>}
      </details>)}
      {!!data.vouchers.length&&<details className="border-t text-sm"><summary className="min-h-11 cursor-pointer py-3">{t('ptCash.history')} · {data.vouchers.length}</summary>
        {data.vouchers.map(v=><p key={v.id} className="break-all border-t py-2">{v.reference} · {formatVND(v.amount)} · {date(v.matchedAt)} · {v.id}{v.voided&&' · '+t('ptCash.voided')}</p>)}
      </details>}
    </>}
    <Button className="h-auto min-h-11 max-w-full whitespace-normal" variant="outline" disabled={busy} onClick={()=>reload(n=>n+1)}>{t('ptCash.refresh')}</Button>
  </>;
}
