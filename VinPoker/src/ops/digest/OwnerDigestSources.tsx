import OperatingSources from "./OwnerOperatingSources";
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

function PayoutSources({data,onDenied}:{data:OwnerDailyDigestReport;onDenied:()=>void}) {
  const [state,setState]=useState<z.infer<typeof payout>|"loading"|"failed"|null>(null);
  async function load() {
    setState("loading");
    try {
      const {supabase}=await import("@/integrations/supabase/client");
      const response=await supabase.rpc("assistant_owner_payout_sources" as never,{
        p_club_id:data.clubId,p_business_date:data.reportDate,p_revision:data.snapshot!.revision,
      } as never);
      if(response.status===401 || response.status===403 || response.error?.code==="42501") return onDenied();
      if(response.error) throw response.error;
      const r=payout.parse(response.data);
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
      setState(r);
    } catch {setState("failed");}
  }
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

function PayrollSources({data,onDenied}:{data:OwnerDailyDigestReport;onDenied:()=>void}) {
  const [state,setState]=useState<z.infer<typeof payroll>|"loading"|"failed"|null>(null);
  async function load() {
    setState("loading");
    try {
      const {supabase}=await import("@/integrations/supabase/client");
      const response=await supabase.rpc("assistant_owner_payroll_sources" as never,{
        p_club_id:data.clubId,p_business_date:data.reportDate,p_revision:data.snapshot!.revision,
      } as never);
      if(response.status===401 || response.status===403 || response.error?.code==="42501") return onDenied();
      if(response.error) throw response.error;
      const r=payroll.parse(response.data);
      const receipts=r.rows.flatMap(x=>x.receipt?[x.receipt]:[]);
      if(r.artifact!==data.digestId || r.total!==data.provisionalPayrollAmount ||
        new Set(r.rows.map(x=>x.id)).size!==r.rows.length || new Set(receipts).size!==receipts.length ||
        r.rows.some(x=>x.from>x.to ||
          (["payment_prepared","paid","reconciled"].includes(x.status)!==(x.receipt!==null)) ||
          (["paid","reconciled"].includes(x.status) && x.due!==0)) ||
        r.rows.reduce((s,x)=>s+BigInt(x.due),BigInt(0))!==BigInt(r.total)) throw Error("Payroll source mismatch");
      setState(r);
    } catch {setState("failed");}
  }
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
      sameWindow && sameInstant(snapshot.asOf,source.readAt) && <>
        <OperatingSources key={data.digestId} data={data} registrations={report.registrations}
          foodMargins={report.foodMargins} foodCosts={report.foodCosts} foodSales={report.foodSales} assistedFoodSales={report.assistedFoodSales} onDenied={onDenied} />
        {data.outstandingPayoutAmount!==null && <PayoutSources key={"p"+data.digestId} data={data} onDenied={onDenied} />}
        {data.provisionalPayrollAmount!==null && <PayrollSources key={"w"+data.digestId} data={data} onDenied={onDenied} />}
      </>}
    <p className="pb-3 text-white/75">Số liệu từng nguồn được trình bày riêng. Chưa ghép tỷ lệ hoặc tính đóng góp khi chưa đối chiếu nhóm khách và chứng từ.</p>
  </details>;
}
