import { useState } from "react";
import { z } from "zod";
import type { OwnerDailyDigestReport } from "./ownerDailyDigestReadAdapter";

import type { SupportDaySource as Daily } from "./OwnerSupportDay";

// PostgreSQL timestamps may differ within one JS millisecond.
function sameInstant(a:string,b:string) {
  const fraction = (s:string) => (s.match(/\.(\d+)/)?.[1] ?? "").replace(/0+$/,"");
  return Date.parse(a) === Date.parse(b) && fraction(a) === fraction(b);
}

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
      if(r.artifact!==data.digestId || r.total!==data.outstandingPayoutAmount ||
        new Set(r.rows.map(x=>x.tour)).size!==r.rows.length ||
        new Set(r.rows.map(x=>x.basis==="global"?x.event:x.run)).size!==r.rows.length ||
        r.rows.some(x=>x.basis==="global" && Date.parse(x.closed)>Date.parse(data.snapshot!.asOf)) ||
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
      <p>Tại thời điểm đọc báo cáo, gồm cả giải các ngày trước. Khoản bù quỹ đã nằm trong quỹ thưởng, không cộng thêm vào số phải trả.</p>
      <ul className="max-h-80 overflow-auto">{state.rows.map(x=><li key={x.tour} className="mt-2 border-t border-white/10 pt-2">
        <p>Giải · {x.tour}</p>
        <p>Payout còn lại · {x.due.toLocaleString("vi-VN")} ₫</p>
        {x.basis==="ordinary"?<p>Bản chia thưởng · {x.run}</p>:<>
          <p>Sự kiện nhiều ngày · {x.event}</p>
          <p>Bù quỹ ghi nhận khi chốt · {x.overlay.toLocaleString("vi-VN")} ₫</p>
          <p>Biên nhận chốt · {x.receipt}</p>
          <p>Chốt lúc {x.closed}</p>
        </>}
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
  const status = !data ? "Chưa có nguồn tài chính và vận hành để đối chiếu"
    : !snapshot ? "Digest V1 thiếu mốc thời gian đối chiếu"
    : !source ? "Bản CSKH cũ thiếu mã nguồn"
    : snapshot.revision !== source.revision ? "CRM và Digest V2 khác phiên bản"
    : snapshot.timezone !== report.timezone ? "Khác múi giờ vận hành"
    : !sameInstant(snapshot.asOf,source.readAt) ? "Khác thời điểm dữ liệu"
    : data.freshnessState !== "FRESH" ? "Digest V2 thiếu một phần dữ liệu"
    : "Cùng kỳ và thời điểm đọc";
  return <details className="rounded-xl border border-white/15 px-3 text-sm [overflow-wrap:anywhere]">
    <summary className="cursor-pointer py-3">Đối chiếu nguồn · <span>{status}</span></summary>
    <dl className="space-y-2 pb-3">
      <div><dt className="font-semibold">CRM &amp; AI · Bản {report.revision}</dt>
        <dd>Tạo {report.generatedAt}</dd>
        <dd>{source ? <code>{source.club}/{source.day}/{source.revision}</code> : "Thiếu mã nguồn lịch sử"}</dd></div>
      <div><dt className="font-semibold">Tài chính &amp; Đối soát · Vận hành</dt>
        {data ? <>
          <dd>{snapshot ? "Digest V2 · Bản "+snapshot.revision+" · "+snapshot.timezone : "Digest V1"} · Tạo {data.generatedAt}</dd>
          <dd>{snapshot ? "Dữ liệu đến "+snapshot.asOf : "Thiếu thời điểm dữ liệu"}</dd>
          <dd><code>{data.digestId}</code></dd>
        </> : <dd>Thiếu báo cáo cùng CLB và ngày</dd>}</div>
    </dl>
    {data && snapshot && source && source.revision===snapshot.revision && snapshot.timezone===report.timezone &&
      sameInstant(snapshot.asOf,source.readAt) && data.outstandingPayoutAmount!==null &&
      <PayoutSources key={data.digestId} data={data} onDenied={onDenied} />}
    <p className="pb-3 text-white/75">Số liệu từng nguồn được trình bày riêng. Chưa ghép tỷ lệ hoặc tính đóng góp khi chưa đối chiếu nhóm khách và chứng từ.</p>
  </details>;
}
