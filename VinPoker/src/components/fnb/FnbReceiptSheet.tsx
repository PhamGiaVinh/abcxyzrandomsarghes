import {useTranslation} from "react-i18next";
import {formatVND} from "@/lib/format";
import type {FnbReceipt} from "@/lib/fnbReceipt";
import type {PrintJob} from "@/lib/fnbPrintJobIntent";
export const RECEIPT_CSS = `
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
.fnb-receipt-copy .fnb-receipt-summary td{width:auto;padding:8px 0 0;text-align:left}
.fnb-receipt-total{display:flex;justify-content:space-between;gap:8px;border-top:1px solid #111;padding-top:10px;font-weight:700;font-size:15px}
.fnb-receipt-reprint{text-align:center;font-weight:700;border:1px solid #111;padding:4px;margin:8px 0}
.fnb-receipt-id{display:none}
@media print{
  .fnb-receipt-id{display:table-row}
  .fnb-receipt-copy .fnb-receipt-id th{width:auto;text-align:left;font:10px/1.4 monospace}
  .fnb-receipt-id th::before{content:attr(data-copy-id);white-space:pre-line}
  .fnb-receipt-copy tbody tr{break-inside:avoid}
  .fnb-receipt-copy{padding-bottom:0;border-bottom:0}
  .fnb-receipt-copy table{margin-bottom:0}
  .fnb-receipt-copy .fnb-receipt-summary td{padding-bottom:5mm}
  .fnb-receipt-copy tbody:last-child{break-inside:avoid}
}
@media print{@page{size:80mm auto;margin:0}html,body{width:80mm;margin:0;padding:0;background:#fff}.fnb-receipt-sheet{max-width:80mm}}
`;

export function FnbReceiptSheet({job}:{job:PrintJob}){return <div className="fnb-receipt-sheet" data-print-job={job.id}>{job.copyNumbers.map(number=>{const copy=job.copies[number-1];return <ReceiptCopy key={number} receipt={job.receipt} jobId={job.id} originalJobId={job.originalJobId} point={job.point} name={copy.name} destination={copy.destination} printerLabel={copy.printer_label} number={number} count={job.copies.length} reprint={job.originalJobId!==null}/>})}</div>;}
function ReceiptCopy({ receipt, jobId,originalJobId,point,name, destination,printerLabel,number, count, reprint }: { receipt: FnbReceipt;jobId:string;originalJobId:string|null;point:string; name: string;destination:string;printerLabel:string|null; number: number; count: number; reprint: boolean }) {
  const { t, i18n } = useTranslation();
  const rows = receipt.items.map(item => <tr key={item.id}><td>{item.name}</td><td>{item.quantity}</td><td>{formatVND(item.unitPrice)}</td></tr>);
  return <section className="fnb-receipt-copy" aria-label={t("fnbReceipt.copyAria", { number, name })}>
    <div className="fnb-receipt-club">{receipt.clubName}</div>
    <h2>{t("fnbReceipt.title")}</h2>
    <p className="fnb-receipt-copy-name">{t("fnbReceipt.copyHeading", { number, count, name })}</p>
    <p>{t('fnbPrintConfig.receiptDestination',{destination})}</p>
    {printerLabel&&<p>{t('fnbPrintConfig.receiptPrinter',{printer:printerLabel})}</p>}
    {reprint && <div className="fnb-receipt-reprint">{t("fnbReceipt.reprintBadge")}</div>}
    <p className="fnb-receipt-code">{t("fnbPrintJob.jobCode")} {jobId}</p>
    {originalJobId&&<p className="fnb-receipt-code">{t("fnbPrintJob.originalCode")} {originalJobId}</p>}
    <p>{t("fnbPrintConfig.point")}: {point}</p>
    <p className="fnb-receipt-code">{t("fnbReceipt.orderCode")} {receipt.orderId}</p>
    {receipt.reference && <p className="fnb-receipt-code">{t("fnbReceipt.reference")} {receipt.reference}</p>}
    <p>{new Date(receipt.paidAt).toLocaleString(i18n.resolvedLanguage || "vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</p>
    {receipt.tableLabel && <p>{t("fnbReceipt.location")} {receipt.tableLabel}</p>}
    {receipt.customerName && <p>{t("fnbReceipt.customer")} {receipt.customerName}</p>}
    <table><thead>
      <tr><th>{t("fnbReceipt.item")}</th><th>{t("fnbReceipt.quantity")}</th><th>{t("fnbReceipt.unitPrice")}</th></tr>
      <tr className="fnb-receipt-id" aria-hidden="true">
        <th colSpan={3} data-copy-id={[
          t("fnbReceipt.copyHeading", { number, count, name }),
          reprint && t("fnbReceipt.reprintBadge"),
          t("fnbReceipt.orderCode") + " " + receipt.orderId,
          t("fnbPrintJob.jobCode") + " " + jobId,
          originalJobId && t("fnbPrintJob.originalCode") + " " + originalJobId,
        ].filter(Boolean).join("\n")} />
      </tr></thead>
      <tbody>{rows.slice(0, -1)}</tbody>
      <tbody>
        {rows.slice(-1)}
        <tr className="fnb-receipt-summary">
          <td colSpan={3}>
            <p className="fnb-receipt-total"><span>{t("fnbReceipt.total")}</span><span>{formatVND(receipt.total)}</span></p>
            <p>{t(receipt.complimentary ? "fnbReceipt.comp" : receipt.paymentMethod === "cash" ? "fnbReceipt.cash" : "fnbReceipt.bank")}</p>
          </td>
        </tr>
      </tbody>
    </table>
  </section>;
}
