import { useRef, useState } from "react";
import { z } from "zod";

const names = {club:"Toàn CLB",concierge:"CSKH",staff:"Nhân viên",owner:"Chủ CLB",marketing:"Marketing"};
type Dept = keyof typeof names;
const count = z.number().int().nonnegative().safe();
const money = z.string().regex(/^\d+$/);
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
  }).refine(r => r.calls>0 && r.requests.length===r.calls && r.overruns<=r.settled &&
    r.settled<=r.calls && (r.actual_micros===null)===(r.settled===0) &&
    (r.held_micros==="0")===(r.settled===r.calls))),
}).refine(r=>{
  const ids=r.monthToDate.flatMap(row=>row.requests);
  return new Set(ids).size===ids.length && r.monthToDate.every(row =>
    row.business_day.slice(0,7)===r.day.slice(0,7) && row.business_day<=r.day);
});
type Rows=z.infer<typeof reportSchema>["monthToDate"];
function usd(value:bigint){
  const digits=value.toString().padStart(7,"0");
  return digits.slice(0,-6)+","+digits.slice(-6)+" USD";
}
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
export default function Costs({club,day}:{club:string;day:string}){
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
        const {data,error}=await supabase.rpc("assistant_cost_report" as never,{p_club:club,p_day:day} as never);
        const report=reportSchema.parse(data);
        if(error || report.club!==club || report.day!==day)throw Error();
        setRows(report.monthToDate);
      }else{
        const {data,error}=await supabase.rpc("assistant_budget" as never,{
          p_club:club,p_dept:scope,p_expected:save?cap!.revision:null,p_cap:save?amount:null,
        } as never);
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
          {r.requests.map(id=><p key={id} className="break-all font-mono text-xs">{id}</p>)}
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

const snapshot = z.object({
  currency: z.literal("USD"),
  unit: z.literal("micros"),
  links: z.record(z.string().uuid(), z.object({
    caseId: z.string().uuid(),
    event: z.string().regex(/^\d+:\d+$/),
  })).optional(),
  calls: z.array(z.object({
    request: z.string().uuid(),
    dept: z.enum(["concierge", "staff", "owner", "marketing"]),
    model: z.string().min(1).max(128),
    reserved: z.string().regex(/^[1-9]\d{0,15}$/),
    actual: z.string().regex(/^(0|[1-9]\d{0,15})$/).nullable(),
  })).refine(rows => new Set(rows.map(row => row.request)).size === rows.length),
});

export function SnapshotCosts({ value, closed = [], verified = {} }: {
  value: unknown;
  closed?: string[];
  verified?: Record<string, string>;
}) {
  const parsed = snapshot.safeParse(value);
  if (!parsed.success) return <p>Chi phí AI của bản này chưa có dữ liệu xác minh.</p>;
  const { calls, links } = parsed.data;
  const staffCases = new Set(closed);
  function attribution(request: string) {
    const link = links?.[request];
    if (!link) return "Chưa gắn phiếu";
    const label = verified[link.caseId] === link.event ? "Phiếu AI" :
      staffCases.has(link.caseId) ? "Phiếu nhân viên" : null;
    return label ? label + " · " + link.caseId + " · Sự kiện " + link.event : "Chưa gắn phiếu";
  }
  if (!calls.length) return <p>Chi phí AI · Chưa ghi nhận lượt gọi trong kỳ.</p>;
  const settled = calls.filter(row => row.actual !== null);
  const actual = settled.reduce((sum, row) => sum + BigInt(row.actual!), 0n);
  const held = calls.reduce((sum, row) => row.actual === null ? sum + BigInt(row.reserved) : sum, 0n);
  return <details className="rounded-xl bg-white/5 p-3">
    <summary className="cursor-pointer">Chi phí AI khi lập bản này · {settled.length}/{calls.length} lượt đã đối soát</summary>
    <p>Đã đối soát · {settled.length ? usd(actual) : "Chưa có dữ liệu"}</p>
    <p>Đang giữ · {usd(held)}</p>
    <p>Ngày ghi nhận là ngày bắt đầu giữ ngân sách.</p>
    <ul className="break-all text-sm">
      {calls.map(row => <li key={row.request}>
        {names[row.dept]} · {row.model} · {row.actual === null
          ? "Đang giữ " + usd(BigInt(row.reserved))
          : "Đã đối soát " + usd(BigInt(row.actual))} · {row.request}
        {row.dept === "concierge" && <p>{attribution(row.request)}</p>}
      </li>)}
    </ul>
  </details>;
}