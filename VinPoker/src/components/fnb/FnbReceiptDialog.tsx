import { useTranslation } from "react-i18next";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { readFnbReceipt, type FnbReceipt } from "@/lib/fnbReceipt";
import { formatVND } from "@/lib/format";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {useFnbPrintConfiguration} from '@/hooks/useFnbPrintConfiguration';

const COPY_KEYS = ["customerCopy", "counterCopy", "archiveCopy", "kitchenCopy"];
const RECEIPT_CSS = `
.fnb-receipt-sheet{color:#111;background:#fff;font:12px/1.45 Inter,Arial,sans-serif;width:80mm;max-width:100%;margin:auto}
.fnb-receipt-copy{box-sizing:border-box;padding:5mm 4mm;overflow-wrap:anywhere;break-after:page;border-bottom:1px dashed #999}
.fnb-receipt-copy *{color:inherit;font-family:inherit}
.fnb-receipt-copy:last-child{break-after:auto;border-bottom:0}
.fnb-receipt-copy h2{font-size:16px;margin:8px 0 2px;text-align:center}
.fnb-receipt-copy p{margin:4px 0}
.fnb-receipt-club{text-align:center;font-size:14px;font-weight:700}
.fnb-receipt-copy-name{text-align:center;font-size:11px}
.fnb-receipt-code{font:10px/1.4 monospace;overflow-wrap:anywhere}
.fnb-receipt-copy table{width:100%;border-collapse:collapse;margin:12px 0;table-layout:fixed}
.fnb-receipt-sheet table,.fnb-receipt-sheet th,.fnb-receipt-sheet td{font-size:12px;line-height:1.45}
.fnb-receipt-copy th{text-align:left;border-bottom:1px solid #111;font-weight:600}
.fnb-receipt-copy th,.fnb-receipt-copy td{padding:5px 2px;vertical-align:top}
.fnb-receipt-copy th:nth-child(2),.fnb-receipt-copy td:nth-child(2){width:44px;text-align:center}
.fnb-receipt-copy th:last-child,.fnb-receipt-copy td:last-child{width:78px;text-align:right;font-variant-numeric:tabular-nums}
.fnb-receipt-total{display:flex;justify-content:space-between;gap:8px;border-top:1px solid #111;padding-top:10px;font-weight:700;font-size:15px}
.fnb-receipt-reprint{text-align:center;font-weight:700;border:1px solid #111;padding:4px;margin:8px 0}
@media print{@page{size:80mm auto;margin:0}html,body{width:80mm;margin:0;padding:0;background:#fff}.fnb-receipt-sheet{max-width:80mm}}
`;

type Props={actorId:string;clubId:string;orderId:string;onClose:()=>void};
export function FnbReceiptDialog(props:Props){
 return <FnbReceiptDialogScope key={JSON.stringify([props.actorId,props.clubId,props.orderId])} {...props}/>;
}
function FnbReceiptDialogScope({actorId, clubId, orderId, onClose }:Props) {
  const { t, i18n } = useTranslation();
  const [receipt, setReceipt] = useState<FnbReceipt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [retry, setRetry] = useState(0);
  const defaults=COPY_KEYS.map((key,index)=>({number:index+1,name:t('fnbReceipt.'+key),destination:t('fnbReceipt.'+key),printer_label:null}));
  const config=useFnbPrintConfiguration(actorId,clubId,defaults.slice(0,3));
  const copies=config.copies,copyCount=copies.length,names=copies.map(c=>c.name);
  const [pointDraft,setPointDraft]=useState('counter');
  const [selected, setSelected] = useState([1, 2, 3]);
  const [reprint, setReprint] = useState(false);
  const [printing, setPrinting] = useState(false);
  const busy = useRef(false);
  const lifetime = useRef<object | null>(null);
  const popup = useRef<Window | null>(null);
  const preview = useRef<HTMLDivElement>(null);
  useEffect(()=>{setSelected(Array.from({length:copyCount},(_,i)=>i+1));},[copyCount,config.point]);

  useEffect(() => {
    const current = {};
    lifetime.current = current;
    setReceipt(null); setError(null); setNotice("");
    void readFnbReceipt(supabase, clubId, orderId).then(value => {
      if (lifetime.current === current) setReceipt(value);
    }).catch(cause => {
      if (lifetime.current === current) setError(cause instanceof Error ? cause.message : "fnbReceipt.loadError");
    });
    return () => {
      lifetime.current = null;
      popup.current?.close();
    };
  }, [clubId, orderId, retry]);

  const print = async () => {
    if (!receipt || !preview.current || busy.current || selected.length === 0 || !config.ready) return;
    const current = lifetime.current;
    const win = window.open("", "_blank", "width=440,height=720");
    if (!win) { setNotice("fnbReceipt.popupBlocked"); return; }
    popup.current = win;
    win.opener = null;
    busy.current = true; setPrinting(true); setNotice("");
    try {
      const latest = await readFnbReceipt(supabase, clubId, orderId);
      if (lifetime.current !== current || win.closed) { win.close(); return; }
      if(!await config.verify()){win.close();return;}
      if(lifetime.current!==current||win.closed){win.close();return;}
      if (JSON.stringify(latest) !== JSON.stringify(receipt)) {
        setReceipt(latest);
        setNotice("fnbReceipt.changed");
        win.close(); return;
      }
      if (!preview.current) { win.close(); return; }
      win.document.write("<!doctype html><html><head><meta charset='utf-8'><title>F&amp;B</title><style>" + RECEIPT_CSS + "</style></head><body>" + preview.current.outerHTML + "</body></html>");
      win.document.close();
      win.document.documentElement.lang = i18n.resolvedLanguage || "vi";
      win.document.title = t("fnbReceipt.title") + " " + (receipt.reference || receipt.orderId);
      win.focus();
      await new Promise<void>(resolve => window.setTimeout(resolve, 250));
      if (lifetime.current === current && !win.closed) {
        win.print();
        setNotice("fnbReceipt.printOpened");
      } else win.close();
    } catch (cause) {
      win.close();
      if (lifetime.current === current) {
        setReceipt(null);
        setError(cause instanceof Error ? cause.message : "fnbReceipt.loadError");
      }
    } finally {
      busy.current = false;
      if (lifetime.current === current) setPrinting(false);
    }
  };

  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
      <DialogHeader><DialogTitle>{t("fnbReceipt.title")}</DialogTitle><DialogDescription>{t("fnbReceipt.description")}</DialogDescription></DialogHeader>
      {error ? <div role="alert" className="space-y-3 text-sm text-destructive"><p>{t(error.startsWith("fnbReceipt.") ? error : "fnbReceipt.loadError")}</p><Button variant="outline" onClick={() => setRetry(value => value + 1)}>{t("fnbReceipt.retry")}</Button></div>
        : !receipt ? <p role="status">{t("fnbReceipt.loading")}</p> : <>
          <section className="space-y-3 rounded-lg border border-border p-3" aria-label={t('fnbPrintConfig.title')}>
            <p className="text-sm font-semibold">{t('fnbPrintConfig.title')}</p>
            <label className="block space-y-1 text-sm">{t('fnbPrintConfig.point')}<input value={pointDraft} maxLength={64} disabled={printing||config.saving} onChange={e=>setPointDraft(e.target.value)} className="min-h-11 w-full rounded-md border bg-background px-3"/></label>
            <Button variant="outline" disabled={printing||config.saving||!pointDraft.trim()} onClick={()=>{if(pointDraft.trim()===config.point)void config.reload();else config.setPoint(pointDraft.trim());}}>{t('fnbPrintConfig.reload')}</Button>
            {config.loading?<p role="status" className="text-sm">{t('fnbPrintConfig.loading')}</p>:config.error?<p role="alert" className="text-sm text-destructive">{t(config.error)}</p>:<p role="status" className="text-sm text-muted-foreground">{t(config.missing?'fnbPrintConfig.missing':config.dirty?'fnbPrintConfig.unsaved':'fnbPrintConfig.revision',{revision:config.revision,point:config.point})}</p>}
            <p className="text-xs text-muted-foreground">{t('fnbPrintConfig.routingHint')}</p>
          </section>
          <fieldset disabled={printing||config.loading||config.saving} className="space-y-3">
            <label className="flex min-h-11 items-center justify-between gap-3">{t("fnbReceipt.copyCount")}
              <select disabled={!config.canConfigure||config.blocked} aria-label={t("fnbReceipt.copyCount")} value={copyCount} className="rounded-md border bg-background p-2" onChange={event => {
                const count = Number(event.target.value); config.edit(Array.from({length:count},(_,index)=>copies[index]??defaults[index]));
              }}>{[1, 2, 3, 4].map(count => <option key={count} value={count}>{count}</option>)}</select>
            </label>
            {names.slice(0, copyCount).map((name, index) => <div className="space-y-2 rounded-md border border-border p-3" key={index}><div className="flex items-center gap-3">
              <label className="flex min-h-11 shrink-0 items-center gap-2"><input type="checkbox" checked={selected.includes(index + 1)} onChange={event => setSelected(value => event.target.checked ? [...value, index + 1] : value.filter(id => id !== index + 1))} />{t("fnbReceipt.copyLabel", { number: index + 1 })}</label>
              <input disabled={!config.canConfigure||config.blocked} aria-label={t("fnbReceipt.copyNameLabel", { number: index + 1 })} value={name} maxLength={60} className="min-h-11 min-w-0 flex-1 rounded-md border bg-background px-3" onChange={event => config.edit(copies.map((c,i)=>i===index?{...c,name:event.target.value}:c))} />
            </div><div className="grid gap-2 sm:grid-cols-2"><label className="block space-y-1 text-xs">{t('fnbPrintConfig.destination',{number:index+1})}<input disabled={!config.canConfigure||config.blocked} value={copies[index].destination} maxLength={80} onChange={e=>config.edit(copies.map((c,i)=>i===index?{...c,destination:e.target.value}:c))} className="min-h-11 w-full rounded-md border bg-background px-3"/></label>
              <label className="block space-y-1 text-xs">{t('fnbPrintConfig.printer',{number:index+1})}<input disabled={!config.canConfigure||config.blocked} value={copies[index].printer_label??''} maxLength={120} onChange={e=>config.edit(copies.map((c,i)=>i===index?{...c,printer_label:e.target.value||null}:c))} className="min-h-11 w-full rounded-md border bg-background px-3"/></label></div></div>)}
            {config.canConfigure&&<Button variant="outline" disabled={config.saving||config.blocked||!config.dirty} onClick={()=>void config.save()}>{t(config.saving?'fnbPrintConfig.saving':'fnbPrintConfig.save')}</Button>}
            <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={reprint} onChange={event => setReprint(event.target.checked)} />{t("fnbReceipt.reprintCheckbox")}</label>
          </fieldset>
          <style>{RECEIPT_CSS}</style>
          {!config.loading&&!config.error&&(config.canConfigure||!config.missing)&&<div ref={preview} className="fnb-receipt-sheet" aria-label={t("fnbReceipt.preview")}>
            {copies.map((copy,index)=>selected.includes(index+1)&&<ReceiptCopy key={index} receipt={receipt} name={copy.name} destination={copy.destination} printerLabel={copy.printer_label} number={index+1} count={copyCount} reprint={reprint}/>)}
          </div>}
          <Button disabled={printing || !config.ready || selected.length === 0} onClick={() => { void print(); }}>{t(printing ? "fnbReceipt.verifyingButton" : "fnbReceipt.printButton")}</Button>
        </>}
      {notice && <p role="status" className="text-sm text-muted-foreground">{t(notice)}</p>}
    </DialogContent>
  </Dialog>;
}

function ReceiptCopy({ receipt, name, destination,printerLabel,number, count, reprint }: { receipt: FnbReceipt; name: string;destination:string;printerLabel:string|null; number: number; count: number; reprint: boolean }) {
  const { t, i18n } = useTranslation();
  return <section className="fnb-receipt-copy" aria-label={t("fnbReceipt.copyAria", { number, name })}>
    <div className="fnb-receipt-club">{receipt.clubName}</div>
    <h2>{t("fnbReceipt.title")}</h2>
    <p className="fnb-receipt-copy-name">{t("fnbReceipt.copyHeading", { number, count, name })}</p>
    <p>{t('fnbPrintConfig.receiptDestination',{destination})}</p>
    {printerLabel&&<p>{t('fnbPrintConfig.receiptPrinter',{printer:printerLabel})}</p>}
    {reprint && <div className="fnb-receipt-reprint">{t("fnbReceipt.reprintBadge")}</div>}
    <p className="fnb-receipt-code">{t("fnbReceipt.orderCode")} {receipt.orderId}</p>
    {receipt.reference && <p className="fnb-receipt-code">{t("fnbReceipt.reference")} {receipt.reference}</p>}
    <p>{new Date(receipt.paidAt).toLocaleString(i18n.resolvedLanguage || "vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</p>
    {receipt.tableLabel && <p>{t("fnbReceipt.location")} {receipt.tableLabel}</p>}
    {receipt.customerName && <p>{t("fnbReceipt.customer")} {receipt.customerName}</p>}
    <table><thead><tr><th>{t("fnbReceipt.item")}</th><th>{t("fnbReceipt.quantity")}</th><th>{t("fnbReceipt.unitPrice")}</th></tr></thead><tbody>
      {receipt.items.map(item => <tr key={item.id}><td>{item.name}</td><td>{item.quantity}</td><td>{formatVND(item.unitPrice)}</td></tr>)}
    </tbody></table>
    <p className="fnb-receipt-total"><span>{t("fnbReceipt.total")}</span><span>{formatVND(receipt.total)}</span></p>
    <p>{t(receipt.complimentary ? "fnbReceipt.comp" : receipt.paymentMethod === "cash" ? "fnbReceipt.cash" : "fnbReceipt.bank")}</p>
  </section>;
}
