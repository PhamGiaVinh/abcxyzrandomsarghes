import { PreparedLineRefund } from "./PreparedLineRefund";
import { formatVND } from "@/lib/format";
import { useTranslation } from "react-i18next";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { readFnbReceipt, type FnbReceipt } from "@/lib/fnbReceipt";
import {FnbAuditedPrintPanel} from "./FnbAuditedPrintPanel";
import {fnbShiftBackend} from "@/lib/fnbShiftIntent";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {useFnbPrintConfiguration} from '@/hooks/useFnbPrintConfiguration';

const COPY_KEYS = ["customerCopy", "counterCopy", "archiveCopy", "kitchenCopy"];
type Props={actorId:string;clubId:string;orderId:string;onClose:()=>void};
export function FnbReceiptDialog(props:Props){
 return <FnbReceiptDialogScope key={JSON.stringify([props.actorId,props.clubId,props.orderId])} {...props}/>;
}
function FnbReceiptDialogScope({actorId, clubId, orderId, onClose }:Props) {
  const { t } = useTranslation();
  const [receipt, setReceipt] = useState<FnbReceipt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const defaults=COPY_KEYS.map((key,index)=>({number:index+1,name:t('fnbReceipt.'+key),destination:t('fnbReceipt.'+key),printer_label:null}));
  const config=useFnbPrintConfiguration(actorId,clubId,defaults.slice(0,3));
  const copies=config.copies,copyCount=copies.length,names=copies.map(c=>c.name);
  const [pointDraft,setPointDraft]=useState('counter');
  let backend='';try{backend=fnbShiftBackend(import.meta.env.VITE_SUPABASE_URL);}catch{/* Audit writes remain blocked. */}
  const lifetime = useRef<object | null>(null);

  useEffect(() => {
    const current = {};
    lifetime.current = current;
    setReceipt(null); setError(null);
    void readFnbReceipt(supabase, clubId, orderId).then(value => {
      if (lifetime.current === current) setReceipt(value);
    }).catch(cause => {
      if (lifetime.current === current) setError(cause instanceof Error ? cause.message : "fnbReceipt.loadError");
    });
    return () => {
      lifetime.current = null;
    };
  }, [clubId, orderId, retry]);

  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
      <DialogHeader><DialogTitle>{t("fnbReceipt.title")}</DialogTitle><DialogDescription>{t("fnbReceipt.description")}</DialogDescription></DialogHeader>
      {error ? <div role="alert" className="space-y-3 text-sm text-destructive"><p>{t(error.startsWith("fnbReceipt.") ? error : "fnbReceipt.loadError")}</p><Button variant="outline" onClick={() => setRetry(value => value + 1)}>{t("fnbReceipt.retry")}</Button></div>
        : !receipt ? <p role="status">{t("fnbReceipt.loading")}</p> : <>
          <section className="space-y-3 rounded-lg border border-border p-3" aria-label={t('fnbPrintConfig.title')}>
            <p className="text-sm font-semibold">{t('fnbPrintConfig.title')}</p>
            <label className="block space-y-1 text-sm">{t('fnbPrintConfig.point')}<input value={pointDraft} maxLength={64} disabled={config.saving} onChange={e=>setPointDraft(e.target.value)} className="min-h-11 w-full rounded-md border bg-background px-3"/></label>
            <Button variant="outline" disabled={config.saving||!pointDraft.trim()} onClick={()=>{if(pointDraft.trim()===config.point)void config.reload();else config.setPoint(pointDraft.trim());}}>{t('fnbPrintConfig.reload')}</Button>
            {config.loading?<p role="status" className="text-sm">{t('fnbPrintConfig.loading')}</p>:config.error?<p role="alert" className="text-sm text-destructive">{t(config.error)}</p>:<p role="status" className="text-sm text-muted-foreground">{t(config.missing?'fnbPrintConfig.missing':config.dirty?'fnbPrintConfig.unsaved':'fnbPrintConfig.revision',{revision:config.revision,point:config.point})}</p>}
            <p className="text-xs text-muted-foreground">{t('fnbPrintConfig.routingHint')}</p>
          </section>
          {receipt.items.some(item => item.cancelled) && <section className="space-y-2 rounded-md border p-3 text-sm">
            <p className="font-semibold">{t("fnbReceipt.total")} · {formatVND(receipt.total)}</p>
            {receipt.items.filter(item => item.cancelled).map(item => <div key={item.id}>
              <p>{t("fnbReceipt.cancelledItem", {name: item.name})}</p>
              {!receipt.complimentary && <PreparedLineRefund orderId={orderId} lineId={item.id} label={item.name}
                cancelled onChanged={() => setRetry(value => value + 1)} />}
            </div>)}
          </section>}
          <fieldset disabled={config.loading||config.saving} className="space-y-3">
            <label className="flex min-h-11 items-center justify-between gap-3">{t("fnbReceipt.copyCount")}
              <select disabled={!config.canConfigure||config.blocked} aria-label={t("fnbReceipt.copyCount")} value={copyCount} className="rounded-md border bg-background p-2" onChange={event => {
                const count = Number(event.target.value); config.edit(Array.from({length:count},(_,index)=>copies[index]??defaults[index]));
              }}>{[1, 2, 3, 4].map(count => <option key={count} value={count}>{count}</option>)}</select>
            </label>
            {names.slice(0, copyCount).map((name, index) => <div className="space-y-2 rounded-md border border-border p-3" key={index}><div className="flex items-center gap-3">
              <span className="shrink-0 text-sm">{t("fnbReceipt.copyLabel",{number:index+1})}</span>
              <input disabled={!config.canConfigure||config.blocked} aria-label={t("fnbReceipt.copyNameLabel", { number: index + 1 })} value={name} maxLength={60} className="min-h-11 min-w-0 flex-1 rounded-md border bg-background px-3" onChange={event => config.edit(copies.map((c,i)=>i===index?{...c,name:event.target.value}:c))} />
            </div><div className="grid gap-2 sm:grid-cols-2"><label className="block space-y-1 text-xs">{t('fnbPrintConfig.destination',{number:index+1})}<input disabled={!config.canConfigure||config.blocked} value={copies[index].destination} maxLength={80} onChange={e=>config.edit(copies.map((c,i)=>i===index?{...c,destination:e.target.value}:c))} className="min-h-11 w-full rounded-md border bg-background px-3"/></label>
              <label className="block space-y-1 text-xs">{t('fnbPrintConfig.printer',{number:index+1})}<input disabled={!config.canConfigure||config.blocked} value={copies[index].printer_label??''} maxLength={120} onChange={e=>config.edit(copies.map((c,i)=>i===index?{...c,printer_label:e.target.value||null}:c))} className="min-h-11 w-full rounded-md border bg-background px-3"/></label></div></div>)}
            {config.canConfigure&&<Button variant="outline" disabled={config.saving||config.blocked||!config.dirty} onClick={()=>void config.save()}>{t(config.saving?'fnbPrintConfig.saving':'fnbPrintConfig.save')}</Button>}

          </fieldset>
          <FnbAuditedPrintPanel key={JSON.stringify([actorId,clubId,orderId,config.point,backend])} scope={{actorId,clubId,orderId,point:config.point,backend}} config={config.ready?{revision:config.revision,copies}:null}/>
        </>}
    </DialogContent>
  </Dialog>;
}
