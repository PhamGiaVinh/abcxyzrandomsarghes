import OperatingSources, { verifyOperations } from "./OwnerOperatingSources";
import { useState } from "react";
import { z } from "zod";
import type { OwnerDailyDigestReport } from "./ownerDailyDigestReadAdapter";

import type { SupportDaySource as Daily } from "./OwnerSupportDay";

import { compareDigestTime } from "./ownerDigestV2";

const sameInstant = (a:string,b:string) => compareDigestTime(a,b)===0;

export function matchesCrmSource(club:string, report:Daily) {
  const source = report.crmSource;
  return !source || (source.club === club && source.day === report.day &&
    source.revision === report.revision && sameInstant(source.readAt,report.generatedAt));
}

const money=z.number().int().safe().nonnegative();
const base={tour:z.string().uuid(),due:money};
const payout=z.object({
  artifact:z.string().uuid(), total:money, rows:z.array(z.discriminatedUnion("basis",[
    z.object({...base,basis:z.literal("ordinary"),run:z.string().uuid()}).strict(),
    z.object({...base,basis:z.literal("individual"),event:z.string().uuid(),awards:z.array(z.object({
      receipt:z.string().uuid(),at:z.string().datetime({offset:true}),amount:money,payment:z.string().uuid().nullable(),
    }).strict()).min(1)}).strict(),
    z.object({...base,basis:z.literal("global"),event:z.string().uuid(),receipt:z.string().uuid(),
      overlay:money,closed:z.string().datetime({offset:true})}).strict(),
  ])).min(1),
}).strict();

export type VerifiedPayoutRows=z.infer<typeof payout>["rows"];

function verifyPayout(raw:unknown,data:OwnerDailyDigestReport) {
  const r=payout.parse(raw);
  const awards=r.rows.flatMap(x=>x.basis==="individual"?x.awards:[]);
  const payments=awards.flatMap(a=>a.payment?[a.payment]:[]);
  if(r.artifact!==data.digestId || r.total!==data.outstandingPayoutAmount ||
    new Set(r.rows.map(x=>x.tour)).size!==r.rows.length ||
    new Set(r.rows.map(x=>x.basis==="ordinary"?x.run:x.event)).size!==r.rows.length ||
    new Set(awards.map(a=>a.receipt)).size!==awards.length || new Set(payments).size!==payments.length ||
    awards.some(a=>!(compareDigestTime(a.at,data.snapshot!.asOf)<=0)) ||
    r.rows.some(x=>x.basis==="individual" &&
      x.awards.reduce((s,a)=>a.payment?s:s+BigInt(a.amount),BigInt(0))!==BigInt(x.due)) ||
    r.rows.some(x=>x.basis==="global" && !(compareDigestTime(x.closed,data.snapshot!.asOf)<=0)) ||
    r.rows.reduce((s,x)=>s+BigInt(x.due),BigInt(0))!==BigInt(r.total)) throw Error("Payout source mismatch");
  return r;
}

function PayoutSources({data,state,load}:Check<z.infer<typeof payout>> & {data:OwnerDailyDigestReport}) {
  return <section className="pb-3">
    <button type="button" className="py-3 underline" onClick={load} disabled={state==="loading"}>
      {state==="loading"?"Đang đối chiếu…":"Xem payout theo giải"}
    </button>
    {state==="failed" && <p>Chưa xác minh được nguồn payout của bản này.</p>}
    {state && typeof state==="object" && <>
      <p className="font-semibold">Còn phải trả · {state.total.toLocaleString("vi-VN")} ₫</p>
      {state.rows.some(x=>x.basis==="individual") &&
        <p className="text-amber-200">Có giải mới chốt thưởng từng người. Tổng này chưa gồm các hạng chưa chốt.</p>}
      <p>Tại thời điểm đọc báo cáo, gồm cả giải các ngày trước. Khoản bù quỹ đã nằm trong quỹ thưởng, không cộng thêm vào số phải trả.</p>
      <ul className="max-h-80 overflow-auto">{state.rows.map(x=><li key={x.tour} className="mt-2 border-t border-white/10 pt-2">
        <p>Giải · {x.tour}</p>
        <p>{x.basis==="individual"?"Thưởng cá nhân còn phải trả":"Payout còn lại"} · {x.due.toLocaleString("vi-VN")} ₫</p>
        {x.basis==="ordinary"?<p>Bản chia thưởng · {x.run}</p>:x.basis==="individual"?<>
          <p>Sự kiện nhiều ngày · {x.event}</p>
          <p>Chưa chốt toàn giải.</p>
          <details>
            <summary className="cursor-pointer py-3">Xem {x.awards.length} biên nhận cá nhân</summary>
            {x.awards.map(a=><div key={a.receipt} className="py-2">
              <p>Chốt cá nhân · {a.receipt}</p>
              <p>{a.amount.toLocaleString("vi-VN")} ₫ · {a.at}</p>
              {a.payment?<p>Chứng từ đã chi · {a.payment}</p>:<p>{a.amount?"Chưa chi":"Không phát sinh chi"}</p>}
            </div>)}
          </details>
        </>:<>
          <p>Sự kiện nhiều ngày · {x.event}</p>
          <p className="font-semibold">{compareDigestTime(x.closed,data.snapshot!.start)<0 ? "Chốt trước ngày nghiệp vụ" :
            compareDigestTime(x.closed,data.snapshot!.endExclusive)<0 ? "Chốt trong ngày nghiệp vụ" : "Chốt sau ngày nghiệp vụ"}</p>
          <p>Bù quỹ ghi nhận khi chốt · {x.overlay.toLocaleString("vi-VN")} ₫</p>
          <p>Biên nhận chốt · {x.receipt}</p>
          <p>Chốt lúc <time dateTime={x.closed}>{new Date(x.closed).toLocaleString("vi-VN",{timeZone:data.snapshot!.timezone,hourCycle:"h23"})}</time> · {data.snapshot!.timezone}</p>
          <p className="text-white/75">Khoản bù của toàn sự kiện, chưa phân bổ cho đơn qua bot.</p>
        </>}
      </li>)}</ul>
    </>}
  </section>;
}

const payrollStatus={
  submitted:"Đã trình",approved:"Đã duyệt",locked:"Đã khóa",payment_prepared:"Đã lập chứng từ",
  paid:"Đã trả",reconciled:"Đã đối soát",
};
const payroll=z.object({
  artifact:z.string().uuid(),total:money,rows:z.array(z.object({
    id:z.string().uuid(),from:z.string().date(),to:z.string().date(),due:money,
    status:z.enum(["submitted","approved","locked","payment_prepared","paid","reconciled"]),
    receipt:z.string().uuid().nullable(),
  }).strict()).min(1),
}).strict();

function verifyPayroll(raw:unknown,data:OwnerDailyDigestReport) {
  const r=payroll.parse(raw);
  const receipts=r.rows.flatMap(x=>x.receipt?[x.receipt]:[]);
  if(r.artifact!==data.digestId || r.total!==data.provisionalPayrollAmount ||
    new Set(r.rows.map(x=>x.id)).size!==r.rows.length || new Set(receipts).size!==receipts.length ||
    r.rows.some(x=>x.from>x.to ||
      (["payment_prepared","paid","reconciled"].includes(x.status)!==(x.receipt!==null)) ||
      (["paid","reconciled"].includes(x.status) && x.due!==0)) ||
    r.rows.reduce((s,x)=>s+BigInt(x.due),BigInt(0))!==BigInt(r.total)) throw Error("Payroll source mismatch");
  return r;
}

function PayrollSources({state,load}:Check<z.infer<typeof payroll>>) {
  return <section className="pb-3">
    <button type="button" className="py-3 underline" onClick={load} disabled={state==="loading"}>
      {state==="loading"?"Đang đọc kỳ lương…":"Xem lương dealer theo kỳ"}
    </button>
    {state==="failed" && <p>Chưa xác minh được nguồn lương của bản này.</p>}
    {state && typeof state==="object" && <>
      <p className="font-semibold">Lương dealer chờ chi · {state.total.toLocaleString("vi-VN")} ₫</p>
      <p>Số còn phải trả tại thời điểm lập báo cáo, gồm cả kỳ đã trình đang chờ duyệt. Chưa phân bổ cho từng giải.</p>
      <ul className="max-h-80 overflow-auto">{state.rows.map(x=><li key={x.id} className="mt-2 border-t border-white/10 pt-2">
        <p>{x.from} – {x.to} · {payrollStatus[x.status]}</p>
        <p>Chờ chi · {x.due.toLocaleString("vi-VN")} ₫</p>
        <p>Mã kỳ lương · {x.id}</p>
        {x.receipt && <p>Chứng từ thanh toán · {x.receipt}</p>}
      </li>)}</ul>
    </>}
  </section>;
}

type CheckState<T> = T | "loading" | "failed" | null;
type Check<T> = {state:CheckState<T>;load:()=>void};

// A combined check starts several reads together. Share only the in-flight module import.
const importClient=()=>import("@/integrations/supabase/client");
let importing:ReturnType<typeof importClient>|undefined;
function useSourceCheck<T>(data:OwnerDailyDigestReport,onDenied:()=>void,
  method:"assistant_owner_operating_sources"|"assistant_owner_payout_sources"|"assistant_owner_payroll_sources",
  verify:(raw:unknown,data:OwnerDailyDigestReport)=>T):Check<T> {
  const [state,setState]=useState<CheckState<T>>(null);
  async function load() {
    setState("loading");
    try {
      const {supabase}=await (importing??=importClient().finally(()=>{importing=undefined;}));
      const response=await supabase.rpc(method as never,{
        p_club_id:data.clubId,p_business_date:data.reportDate,p_revision:data.snapshot!.revision,
      } as never);
      if(response.status===401 || response.status===403 || response.error?.code==="42501") return onDenied();
      if(response.error) throw response.error;
      setState(verify(response.data,data));
    } catch {setState("failed");}
  }
  return {state,load};
}

function ReceiptChecks({data,report,onDenied}:{data:OwnerDailyDigestReport;report:Daily;onDenied:()=>void}) {
  const ops=useSourceCheck(data,onDenied,"assistant_owner_operating_sources",verifyOperations);
  const due=useSourceCheck(data,onDenied,"assistant_owner_payout_sources",verifyPayout);
  const wages=useSourceCheck(data,onDenied,"assistant_owner_payroll_sources",verifyPayroll);
  const busy=[ops,due,wages].some(x=>x.state==="loading");
  function checkAll() {
    ops.load();
    if(data.outstandingPayoutAmount!==null) due.load();
    if(data.provisionalPayrollAmount!==null) wages.load();
  }
  const checks=[
    ["Đăng ký, tham dự và chấm công",ops.state,true],
    ["Rake và phí dịch vụ",ops.state,data.rakeAmount!==null && data.snapshot!.serviceFee!==null],
    ["Tổng F&B toàn CLB sau hủy",ops.state,data.fnbAmount!==null],
    ["Payout",due.state,data.outstandingPayoutAmount!==null],
    ["Lương dealer",wages.state,data.provisionalPayrollAmount!==null],
  ] as const;
  return <>
    <section aria-label="Tiến độ đối chiếu nguồn" className="mb-3 border-y border-white/15 py-3">
      <h4 className="font-semibold">Đối chiếu chứng từ · Bản {report.revision}</h4>
      <p>CRM &amp; AI · Khớp kỳ và thời điểm đọc với Digest V2</p>
      <ul aria-live="polite" className="my-2 space-y-1">
        {checks.map(([name,state,available])=>{
          const text=!available?"Thiếu nguồn":state==="failed"?"Cần kiểm tra":
            state==="loading"?"Đang kiểm tra":state?"Đã khớp":"Chưa kiểm tra";
          return <li key={name} className={!available||state==="failed"?"text-amber-200":state&&typeof state==="object"?"text-emerald-200":""}>
            {name} · {text}
          </li>;
        })}
      </ul>
      <p className="text-white/75">Đối chiếu từng chỉ số với chứng từ của bản này. Số tiền vẫn là tạm tính.</p>
      <button type="button" className="mt-3 min-h-11 rounded-xl bg-emerald-300 px-4 font-semibold text-emerald-950 disabled:opacity-60"
        disabled={busy} onClick={checkAll}>Kiểm tra các nguồn cùng phiên bản</button>
    </section>
    <OperatingSources payoutRows={due.state && typeof due.state==="object" ? due.state.rows : undefined} data={data} registrations={report.registrations} {...ops}
      foodSupport={report.foodSupport} foodMargins={report.foodMargins} foodCosts={report.foodCosts} foodSales={report.foodSales} assistedFoodSales={report.assistedFoodSales} />
    {data.outstandingPayoutAmount!==null && <PayoutSources data={data} {...due} />}
    {data.provisionalPayrollAmount!==null && <PayrollSources {...wages} />}
  </>;
}

export default function OwnerDigestSources({club,report,digest,onDenied}:{
  club:string; report:Daily; digest?:OwnerDailyDigestReport; onDenied:()=>void;
}) {
  const data = digest?.clubId === club && digest.reportDate === report.day ? digest : undefined;
  const snapshot = data?.snapshot;
  const source = report.crmSource;
  const sameWindow = snapshot && sameInstant(snapshot.start,report.start) &&
    sameInstant(snapshot.endExclusive,report.endExclusive);
  const status = !data ? "Chưa có nguồn tài chính và vận hành để đối chiếu"
    : !snapshot ? "Digest V1 thiếu mốc thời gian đối chiếu"
    : !source ? "Bản CSKH cũ thiếu mã nguồn"
    : snapshot.revision !== source.revision ? "CRM và Digest V2 khác phiên bản"
    : snapshot.timezone !== report.timezone ? "Khác múi giờ vận hành"
    : !sameWindow ? "Khác khoảng thời gian nghiệp vụ"
    : !sameInstant(snapshot.asOf,source.readAt) ? "Khác thời điểm dữ liệu"
    : data.freshnessState !== "FRESH" ? "Digest V2 thiếu một phần dữ liệu"
    : "Cùng kỳ và thời điểm đọc";
  return <details data-morning="finance" className="rounded-xl border border-white/15 px-3 text-sm [overflow-wrap:anywhere]">
    <summary className="cursor-pointer py-3">Đối chiếu nguồn · <span>{status}</span></summary>
    <dl className="space-y-2 pb-3">
      <div><dt className="font-semibold">CRM &amp; AI · Bản {report.revision}</dt>
        <dd>Tạo {report.generatedAt}</dd>
        <dd>{source ? <code>{source.club}/{source.day}/{source.revision}</code> : "Thiếu mã nguồn lịch sử"}</dd></div>
      <div><dt className="font-semibold">Tài chính &amp; Đối soát · Vận hành</dt>
        {data ? <>
          <dd>{snapshot ? "Digest V2 · Bản "+snapshot.revision+" · "+snapshot.timezone : "Digest V1"} · Tạo {data.generatedAt}</dd>
          {snapshot && !sameWindow && <>
            <dd>Khoảng của Digest · {snapshot.start} – {snapshot.endExclusive}</dd>
            <dd>Khoảng của CSKH · {report.start} – {report.endExclusive}</dd>
          </>}
          <dd>{snapshot ? "Dữ liệu đến "+snapshot.asOf : "Thiếu thời điểm dữ liệu"}</dd>
          <dd><code>{data.digestId}</code></dd>
        </> : <dd>Thiếu báo cáo cùng CLB và ngày</dd>}</div>
    </dl>
    {data && snapshot && source && source.revision===snapshot.revision && snapshot.timezone===report.timezone &&
      sameWindow && sameInstant(snapshot.asOf,source.readAt) &&
      <ReceiptChecks key={[club,report.day,report.revision,snapshot.asOf,data.digestId].join("/")} data={data} report={report} onDenied={onDenied} />}
    <p className="pb-3 text-white/75">Số liệu từng nguồn được trình bày riêng. Chưa ghép tỷ lệ hoặc tính đóng góp khi chưa đối chiếu nhóm khách và chứng từ.</p>
  </details>;
}
