import { useRef, useState } from "react";
import { z } from "zod";

import { names, usd } from "./OwnerSupportDaySnapshotCosts";
export { SnapshotCosts } from "./OwnerSupportDaySnapshotCosts";
type Dept = keyof typeof names;
const count = z.number().int().nonnegative().safe();
const money = z.string().regex(/^\d+$/);
const perCall = z.string().regex(/^(0|[1-9]\d{0,15})$/).refine(n=>Number.isSafeInteger(Number(n)));
const receiptSchema = z.object({
  tariff:z.string(),promptNano:count,completionNano:count,
  promptTokens:count.nullable(),completionTokens:count.nullable(),
  actualMicros:perCall.nullable(),reservedMicros:perCall,
}).refine(item=>{
  const {promptNano,completionNano,promptTokens,completionTokens,actualMicros}=item;
  if(item.tariff!=="usd-nano-v1/"+promptNano+"/"+completionNano ||
    !(promptNano || completionNano) || item.reservedMicros==="0")return false;
  if(actualMicros===null)return promptTokens===null && completionTokens===null;
  if(promptTokens===null || completionTokens===null || !Number.isSafeInteger(promptTokens+completionTokens))return false;
  const nano=BigInt(promptNano)*BigInt(promptTokens)+BigInt(completionNano)*BigInt(completionTokens);
  return ((nano+999n)/1000n).toString()===actualMicros;
});
type Receipt=z.infer<typeof receiptSchema>;
function reconciles(row:{
  usage?:Record<string,Receipt>;requests:string[];settled:number;overruns:number;
  actual_micros:string|null;held_micros:string;
}){
  if(!row.usage)return true;
  const ids=new Set(row.requests);
  let actual=0n,held=0n,settled=0,pending=0,overruns=0;
  for(const [id,item] of Object.entries(row.usage)){
    if(!ids.has(id))return false;
    if(item.actualMicros===null){
      pending++;
      held+=BigInt(item.reservedMicros);
    }else{
      settled++;
      actual+=BigInt(item.actualMicros);
      if(BigInt(item.actualMicros)>BigInt(item.reservedMicros))overruns++;
    }
  }
  // Unmetered legacy calls can coexist with new receipts within one model/day.
  const oldSettled=row.settled-settled, oldPending=ids.size-row.settled-pending;
  const oldActual=BigInt(row.actual_micros??0)-actual, oldHeld=BigInt(row.held_micros)-held;
  const oldOverruns=row.overruns-overruns;
  return oldSettled>=0 && oldPending>=0 && oldOverruns>=0 && oldOverruns<=oldSettled &&
    oldActual>=2n*BigInt(oldOverruns) && (oldSettled>0 || oldActual===0n) &&
    oldHeld>=BigInt(oldPending) && (oldPending>0 || oldHeld===0n);
}
function perMillion(nano:number){
  const digits=String(nano).padStart(4,"0");
  const fraction=digits.slice(-3).replace(/0+$/,"");
  return digits.slice(0,-3)+(fraction?","+fraction:"")+" USD";
}
function TokenSummary({row}:{row:Rows[number]}){
  let verified=0,input=0n,output=0n;
  for(const item of Object.values(row.usage??{})){
    if(item.promptTokens===null || item.completionTokens===null)continue;
    verified++;
    input+=BigInt(item.promptTokens);
    output+=BigInt(item.completionTokens);
  }
  return <div className="space-y-1 px-3 py-2 text-sm tabular-nums">
    <p>Đã xác minh token · {verified}/{row.calls} lượt</p>
    {verified>0 && <p>Tổng đã xác minh · {input.toLocaleString("vi-VN")} vào · {output.toLocaleString("vi-VN")} ra</p>}
  </div>;
}
function UsageReceipt({id,item}:{id:string;item?:Receipt}){
  return <div className="space-y-1 border-t border-white/10 p-3 text-sm tabular-nums">
    <p className="break-all font-mono text-xs text-slate-400">{id}</p>
    {item ? <>
      <p className="font-medium">{item.actualMicros===null
        ? "Đang giữ · "+usd(BigInt(item.reservedMicros))
        : "Đã tính · "+usd(BigInt(item.actualMicros))}</p>
      <p>{item.promptTokens===null || item.completionTokens===null ? "Chưa xác minh số token" :
        item.promptTokens.toLocaleString("vi-VN")+" token vào · "+item.completionTokens.toLocaleString("vi-VN")+" token ra"}</p>
      <p className="text-xs text-slate-400">Đơn giá mỗi triệu token</p>
      <p>{perMillion(item.promptNano)} vào · {perMillion(item.completionNano)} ra</p>
      <p className="break-all text-xs text-slate-400">Bảng giá · {item.tariff}</p>
    </> : <p>Chưa có chứng từ token</p>}
  </div>;
}
const capSchema = z.object({
  club:z.string(),dept:z.string(),revision:count,monthlyMicros:count.nullable(),
}).refine(c => (c.revision===0)===(c.monthlyMicros===null));
const reportSchema = z.object({
  club:z.string(),day:z.string(),currency:z.literal("USD"),
  monthToDate:z.array(z.object({
    business_day:z.string().regex(/^\d{4}-\d\d-\d\d$/),
    dept:z.enum(["concierge","staff","owner","marketing"]),model:z.string().min(1),
    calls:count,settled:count,overruns:count,actual_micros:money.nullable(),
    held_micros:money,requests:z.array(z.string().uuid()),
    usage:z.record(z.string().uuid(),receiptSchema).optional(),
  }).refine(r => r.calls>0 && r.requests.length===r.calls && r.overruns<=r.settled &&
    r.settled<=r.calls && (r.actual_micros===null)===(r.settled===0) &&
    (r.held_micros==="0")===(r.settled===r.calls)).refine(reconciles)),
}).refine(r=>{
  const ids=r.monthToDate.flatMap(row=>row.requests);
  return new Set(ids).size===ids.length && r.monthToDate.every(row =>
    row.business_day.slice(0,7)===r.day.slice(0,7) && row.business_day<=r.day);
});
type Rows=z.infer<typeof reportSchema>["monthToDate"];
function micros(input:string){
  if(!/^\d{1,10}([.,]\d{1,6})?$/.test(input))return null;
  const [whole,fraction=""]=input.split(/[.,]/);
  const value=Number(whole+fraction.padEnd(6,"0"));
  return Number.isSafeInteger(value)?value:null;
}
function Summary({rows,title}:{rows:Rows;title:string}){
  const actual=rows.reduce((sum,r)=>sum+BigInt(r.actual_micros??0),0n);
  const held=rows.reduce((sum,r)=>sum+BigInt(r.held_micros),0n);
  const overruns=rows.reduce((sum,r)=>sum+r.overruns,0);
  return <div className="rounded-xl bg-white/5 p-3">
    <strong>{title}</strong>
    {rows.length ? <>
      <p>Đã đối soát · {rows.some(r=>r.settled)?usd(actual):"Chưa có dữ liệu"}</p>
      <p>Đang giữ · {usd(held)}</p>
      {overruns>0 && <p className="text-amber-300">{overruns} lượt vượt dự toán</p>}
    </> : <p>Chưa ghi nhận lượt gọi.</p>}
  </div>;
}
const btn="min-h-11 rounded-xl border border-emerald-300/40 px-3 disabled:opacity-50";
export default function Costs({club,day,onDenied}:{club:string;day:string;onDenied?:()=>void}){
  const [dept,setDept]=useState<Dept>("club");
  const [cap,setCap]=useState<z.infer<typeof capSchema>>();
  const [rows,setRows]=useState<Rows>();
  const [input,setInput]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const lock=useRef(false);
  const amount=micros(input);
  async function request(mode:"report"|"read"|"save",scope:Dept=dept){
    if(lock.current)return;
    const save=mode==="save";
    if(save && (!cap || cap.dept!==scope || amount===null ||
      !window.confirm("Áp dụng ngay hạn mức tháng "+usd(BigInt(amount))+" cho "+names[scope]+"?")))return;
    lock.current=true;
    setBusy(true);
    setError("");
    if(mode==="report")setRows(undefined);
    else {setCap(undefined);setInput("");}
    try{
      const {supabase}=await import("@/integrations/supabase/client");
      if(mode==="report"){
        const {data,error,status}=await supabase.rpc("assistant_cost_report" as never,{p_club:club,p_day:day} as never);
        if(onDenied && (status===401 || status===403 || error?.code==="42501"))return onDenied();
        const report=reportSchema.parse(data);
        if(error || report.club!==club || report.day!==day)throw Error();
        setRows(report.monthToDate);
      }else{
        const {data,error,status}=await supabase.rpc("assistant_budget" as never,{
          p_club:club,p_dept:scope,p_expected:save?cap!.revision:null,p_cap:save?amount:null,
        } as never);
        if(onDenied && (status===401 || status===403 || error?.code==="42501"))return onDenied();
        const next=capSchema.parse(data);
        if(error || next.club!==club || next.dept!==scope ||
          (save && (next.revision!==cap!.revision+1 || next.monthlyMicros!==amount)))throw Error();
        setCap(next);
      }
    }catch{
      setError(mode==="report"?"Chưa tải được chi phí.":"Chưa xác minh được hạn mức. Đọc lại trước khi chỉnh.");
    }finally{lock.current=false;setBusy(false);}
  }
  const selected=rows?.filter(r=>dept==="club" || dept===r.dept);
  return <section className="space-y-3 border-t border-white/10 pt-3" aria-busy={busy}>
    <button type="button" className={btn} disabled={busy} onClick={()=>request("report")}>Xem chi phí AI</button>
    {error && <p role="alert">{error}</p>}
    {selected && <>
      <label className="block">Phạm vi chi phí
        <select value={dept} disabled={busy} className="ml-2 min-h-11 rounded-lg bg-slate-900 px-2"
          onChange={e=>{const scope=e.target.value as Dept;setDept(scope);void request("read",scope);}}>
          {Object.entries(names).map(([id,label])=><option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <p>Chi phí cập nhật theo lần đối soát gần nhất, tính theo ngày bắt đầu giữ ngân sách.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <Summary rows={selected.filter(r=>r.business_day===day)} title={"Ngày "+day}/>
        <Summary rows={selected} title={"Từ đầu tháng đến "+day}/>
      </div>
      <details>
        <summary className="cursor-pointer py-2">Chi tiết theo model và mã yêu cầu</summary>
        {selected.map(r=><details key={r.requests[0]} className="break-words py-2">
          <summary>{r.business_day} · {names[r.dept]} · {r.model} · Đã đối soát {r.settled}/{r.calls} lượt</summary>
          <Summary rows={[r]} title={r.model}/>
          <TokenSummary row={r}/>
          {r.requests.map(id=><UsageReceipt key={id} id={id} item={r.usage?.[id]}/>)}
        </details>)}
      </details>
      <button type="button" className={btn} disabled={busy} onClick={()=>request("read")}>Đọc hạn mức hiện tại</button>
      {cap && <>
        <p>{names[dept]} · {cap.monthlyMicros===null?"Chưa đặt hạn mức":usd(BigInt(cap.monthlyMicros))+" mỗi tháng"}</p>
        <p className="text-sm">Áp dụng ngay và lặp lại hằng tháng. Thiếu hạn mức CLB hoặc bộ phận, hoặc đặt 0, sẽ chặn lượt gọi mới qua bộ kiểm soát.</p>
        <label className="block">Hạn mức mới (USD)
          <input className="block min-h-11 rounded-lg bg-slate-900 px-2" inputMode="decimal" maxLength={17}
            value={input} onChange={e=>setInput(e.target.value)}/>
        </label>
        {input && amount===null && <p>Nhập số không âm, tối đa 6 chữ số thập phân.</p>}
        <button type="button" className={btn} disabled={busy || amount===null || amount===cap.monthlyMicros}
          onClick={()=>request("save")}>Lưu hạn mức</button>
      </>}
    </>}
  </section>;
}
