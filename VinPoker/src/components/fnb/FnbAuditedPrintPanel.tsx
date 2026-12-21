import {useEffect,useId,useRef,useState} from 'react';
import {flushSync} from 'react-dom';
import {useTranslation} from 'react-i18next';
import {Button} from '@/components/ui/button';
import {useFnbPrintJobs} from '@/hooks/useFnbPrintJobs';
import type {FnbPrintCopy} from '@/lib/fnbPrintConfig';
import type {PrintJob,PrintScope} from '@/lib/fnbPrintJobIntent';
import {FnbReceiptSheet,RECEIPT_CSS} from './FnbReceiptSheet';

export function FnbAuditedPrintPanel({scope,config}:{scope:PrintScope;config:{revision:number;copies:FnbPrintCopy[]}|null}){
 const {t,i18n}=useTranslation(),jobs=useFnbPrintJobs(scope);
 const [selected,setSelected]=useState<number[]>([]),[reason,setReason]=useState(''),[snapshot,setSnapshot]=useState<PrintJob|null>(null),[notice,setNotice]=useState(''),[printing,setPrinting]=useState(false);
 const copyId=useId();
 const root=jobs.history.find(r=>r.job?.originalJobId===null)?.job??null,current=jobs.current,job=current?.job;
 const portal=useRef<HTMLDivElement>(null),popup=useRef<Window|null>(null),alive=useRef(true),busy=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;popup.current?.close();};},[]);
 useEffect(()=>{setSelected(root?.copyNumbers??[]);},[root?.id]);
 const print=async(continuation=false)=>{
  if(busy.current||jobs.busy||jobs.blocked||jobs.accessDenied)return;
  busy.current=true;setPrinting(true);setNotice('');const win=window.open('','_blank','width=440,height=720');
  if(!win){busy.current=false;setPrinting(false);setNotice('fnbReceipt.popupBlocked');return;}
  popup.current=win;win.opener=null;let called=false;
  const native=async(frozen:PrintJob)=>{
   if(!alive.current||win.closed)throw Error('fnbPrintJob.retired');flushSync(()=>setSnapshot(frozen));
   const sheet=portal.current?.firstElementChild;if(!sheet||sheet.getAttribute('data-print-job')!==frozen.id)throw Error('fnbPrintJob.invalid');
   win.document.write("<!doctype html><html><head><meta charset='utf-8'><title>F&amp;B</title><style>"+RECEIPT_CSS+'</style></head><body>'+sheet.outerHTML+'</body></html>');win.document.close();
   win.document.documentElement.lang=i18n.resolvedLanguage||'vi';win.document.title=t('fnbReceipt.title')+' '+frozen.id;win.focus();
   await new Promise<void>(resolve=>window.setTimeout(resolve,250));if(!alive.current||win.closed)throw Error('fnbPrintJob.retired');called=true;win.print();if(alive.current)setNotice('fnbReceipt.printOpened');
  };
  try{if(continuation)await jobs.continuePrint(native);else if(root)await jobs.start({configRevision:root.configRevision,copyNumbers:[...selected].sort((a,b)=>a-b),originalJobId:root.id},native);
   else if(config)await jobs.start({configRevision:config.revision,copyNumbers:config.copies.map(c=>c.number),originalJobId:null},native);
  }finally{if(!called)win.close();busy.current=false;if(alive.current)setPrinting(false);}
 };
 const locked=jobs.busy||printing,grant=current?.events.some(e=>e.type==='dispatch_authorized')??false,browser=current?.events.some(e=>e.type==='browser_dialog_opened')??false;
 const pending=jobs.pending,canContinue=!!pending&&['created','claiming'].includes(pending.stage)&&job?.requestId===pending.intent.requestId&&!grant&&!jobs.observation&&jobs.error!=='fnbPrintJob.rejected';
 return <section className="space-y-4 rounded-lg border border-border p-3" aria-label={t('fnbPrintJob.title')}>
  <h3 className="font-semibold">{t('fnbPrintJob.title')}</h3><p className="text-xs text-muted-foreground">{t('fnbPrintJob.noPaperProof')}</p>
  <Button variant="outline" disabled={locked} onClick={()=>void jobs.recover()}>{t('fnbPrintJob.recover')}</Button>
  {jobs.loading&&<p role="status">{t('fnbPrintJob.loading')}</p>}
  {jobs.error&&<p role="alert" className="break-words text-sm text-destructive">{t(jobs.error)}</p>}
  {notice&&<p role="status" className="text-sm">{t(notice)}</p>}
  {!jobs.accessDenied&&<>
   {pending?<div className="flex flex-wrap gap-2"><Button disabled={locked||!canContinue} onClick={()=>void print(true)}>{t('fnbPrintJob.continue')}</Button><Button variant="outline" disabled={locked||!!jobs.observation} onClick={()=>void jobs.reviewed()}>{t('fnbPrintJob.reviewedButton')}</Button></div>:!jobs.observation&&<>
    {root?<fieldset disabled={locked} className="space-y-2"><legend className="text-sm">{t('fnbPrintJob.selectionHint')}</legend>
     {root.copyNumbers.map(n=>{
      const copy=root.copies[n-1],description=copyId+'-'+n;
      return <label key={n} className="flex min-h-11 items-center gap-2">
       <input type="checkbox" aria-label={t('fnbPrintJob.chooseCopy',{number:n})} aria-describedby={description}
        checked={selected.includes(n)} onChange={e=>setSelected(old=>e.target.checked?[...old,n]:old.filter(v=>v!==n))}/>
       <span className="min-w-0 break-words">{t('fnbPrintJob.chooseCopy',{number:n})}
        <span id={description} className="block text-xs text-muted-foreground">
         {copy.name} · {t('fnbPrintConfig.receiptDestination',{destination:copy.destination})}
         {copy.printer_label&&<> · {t('fnbPrintConfig.receiptPrinter',{printer:copy.printer_label})}</>}
        </span>
       </span>
      </label>;
     })}
     <Button disabled={locked||!selected.length||jobs.blocked||!jobs.verified} onClick={()=>void print()}>{t('fnbPrintJob.reprint')}</Button></fieldset>
     :<><Button disabled={locked||jobs.loading||jobs.blocked||!jobs.verified||!config||jobs.history.length>0} onClick={()=>void print()}>{t('fnbPrintJob.create',{count:config?.copies.length??0})}</Button>{!config&&<p className="text-sm text-muted-foreground">{t('fnbPrintJob.configNeeded')}</p>}{jobs.history.length>0&&<p role="alert">{t('fnbPrintJob.rootMissing')}</p>}</>}
   </>}
   {job&&<>
    <p className="break-all text-xs font-mono">{t('fnbPrintJob.jobCode')} {job.id}</p><style>{RECEIPT_CSS}</style><div aria-label={t('fnbReceipt.preview')}><FnbReceiptSheet job={job}/></div>
    <ul className="space-y-1 text-xs">{current.events.map(e=><li key={e.id} className="break-words">{t('fnbPrintJob.event_'+e.type)}{e.copyNumber>0?` · ${t('fnbReceipt.copyLabel',{number:e.copyNumber})}`:''} · {t('fnbPrintJob.reporter',{actor:e.reportedBy})}{e.reason?` · ${e.reason}`:''}</li>)}</ul>
    <label className="block space-y-1 text-sm">{t('fnbPrintJob.reason')}<input value={reason} maxLength={240} onChange={e=>setReason(e.target.value)} disabled={locked} className="min-h-11 w-full rounded-md border bg-background px-3"/></label>
    {job.copyNumbers.map(n=><div key={n} className="flex flex-wrap gap-2"><Button variant="outline" disabled={locked||!browser||!!jobs.observation||current.events.some(e=>e.type==='paper_confirmed'&&e.copyNumber===n)} onClick={()=>void jobs.observe(current,'paper_confirmed',n,null)}>{t('fnbPrintJob.confirmPaper',{number:n})}</Button><Button variant="outline" disabled={locked||!grant||!reason.trim()||!!jobs.observation||current.events.some(e=>e.type==='print_failed'&&e.copyNumber===n)} onClick={()=>void jobs.observe(current,'print_failed',n,reason.trim())}>{t('fnbPrintJob.reportFailure',{number:n})}</Button></div>)}
   </>}
   {jobs.history.length>0&&<details><summary className="min-h-11 cursor-pointer text-sm">{t('fnbPrintJob.history')}</summary><div className="space-y-2">{jobs.history.map(entry=><Button key={entry.job!.id} variant="outline" disabled={locked} className="h-auto min-h-11 w-full whitespace-normal break-all text-xs" onClick={()=>jobs.select(entry)}>{t('fnbPrintJob.selectJob',{id:entry.job!.id})}</Button>)}</div></details>}
   <div hidden aria-hidden="true" ref={portal}>{snapshot&&<FnbReceiptSheet job={snapshot}/>}</div>
  </>}
 </section>;
}
