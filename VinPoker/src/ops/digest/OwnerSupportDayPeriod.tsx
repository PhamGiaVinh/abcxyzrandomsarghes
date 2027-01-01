import { useState } from "react";
import { z } from "zod";
import { WorkCases } from "./OwnerSupportDayWork";
import { effortLabel, shift, verifyWork } from "./ownerWorkEvidence";
import { names, usd } from "./OwnerSupportDaySnapshotCosts";

const labels = {
  contacts: "Tài khoản có tin CSKH xếp hàng",
  answers: "Tin trả lời từ kho tri thức",
  verified: "Phiếu AI được khách xác nhận đủ điều kiện đo",
  opened: "Phiếu mở trong kỳ",
  closed: "Phiếu đóng trong kỳ",
  backlog: "Phiếu còn tồn cuối kỳ",
  registrations: "Lượt đăng ký qua bot",
  rooms: "Đơn phòng đã xác nhận",
  rides: "Đơn xe đã xác nhận",
  meals: "Đơn F&B do bot tạo",
};
const keys = Object.keys(labels) as (keyof typeof labels)[];
const count = z.number().int().safe().nonnegative().nullable();
const measured = count.unwrap();
const intakeSchema = z.object({
  total: measured, verified: measured, staff: measured, open: measured, unknown: measured,
});
const schema = z.object({
  orderDays: z.unknown().optional(),
  intake: intakeSchema.optional(),
  served: z.unknown().optional(),
  servedSources: z.unknown().optional(),
  foodRevenue: z.unknown().optional(),
  effort: z.unknown().optional(),
  intakeCosts: z.unknown().optional(),
  modelCosts: z.unknown().optional(),
  staffReopen7: z.unknown(),
  club: z.string(), period: z.enum(["week","month","range"]), from: z.string().date(), until: z.string().date(),
  sources: z.array(z.object({day:z.string().date(), revision:z.number().int().positive().nullable()})).min(1).max(366),
  metrics: z.object({
    contacts:count, answers:count, verified:count, opened:count, closed:count, backlog:count,
    registrations:count, rooms:count, rides:count, meals:count,
  }).nullable(),
});
const effortCounts=z.object({
  cases:measured, ai:measured, followups:measured, missingTime:measured, missingSample:measured,
  savedSeconds:z.number().refine(n=>Number.isSafeInteger(n*2)).nullable(),
});
const effortSchema=effortCounts.extend({
  from:z.string().date(),until:z.string().date(),samples:measured,
  days:z.array(effortCounts.extend({day:z.string().date(),revision:measured.positive()})).max(366),
});
function periodDuration(value:number|null) {
  if(value===null || Math.abs(value)<60) return effortLabel(value);
  const total=Math.abs(value);
  const hours=Math.floor(total/3600), minutes=Math.floor(total%3600/60), seconds=total%60;
  return (value<0?"Tốn thêm ":"Tiết kiệm ")+[
    hours && hours.toLocaleString("vi-VN")+" giờ",
    minutes && minutes+" phút",
    seconds && seconds.toLocaleString("vi-VN")+" giây",
  ].filter(Boolean).join(" ");
}

function daySource(club:string,source:z.infer<typeof schema>["sources"][number]) {
  return `/club/admin/daily-digest?club=${encodeURIComponent(club)}&date=${source.day}&supportRevision=${source.revision}#support-day`;
}

const serviceKeys = ["registrations","rooms","rides","meals"] as const;
const orderDaysSchema = z.array(z.object({
  day:z.string().date(), revision:measured.positive().max(2147483647),
  registrations:measured, rooms:measured, rides:measured, meals:measured,
})).max(366);

function PeriodOrders({report}:{report:z.infer<typeof schema>}) {
  const days=orderDaysSchema.safeParse(report.orderDays).data;
  const missing=<p className="my-2 text-sm text-amber-200">Chưa đủ căn cứ cộng đơn cho cả kỳ.</p>;
  if (!days || days.length!==report.sources.length ||
    days.some((row,i)=>row.day!==report.sources[i].day || row.revision!==report.sources[i].revision) ||
    serviceKeys.some(key=>days.reduce((sum,row)=>sum+row[key],0)!==report.metrics?.[key])) return missing;
  const rows=days.map(day=>({...day,total:serviceKeys.reduce((sum,k)=>sum+day[k],0)}));
  const total=rows.reduce((sum,row)=>sum+row.total,0);
  if (!Number.isSafeInteger(total)) return missing;
  return <section aria-label="Đơn bot tạo trong kỳ" className="my-3 space-y-2 rounded-xl border border-white/10 p-3 tabular-nums">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="font-semibold">Đơn bot tạo trong kỳ</h3>
      <strong className="text-lg">{total.toLocaleString("vi-VN")} đơn</strong>
    </div>
    <p className="text-sm">Mỗi mã tính một lần theo dịch vụ, kể cả đơn đã hủy. Phòng và xe tính khi xác nhận đặt.</p>
    {total>0 && <details>
      <summary className="cursor-pointer py-3">Xem đơn theo ngày</summary>
      <ul className="max-h-64 divide-y divide-white/10 overflow-auto text-sm">
        {rows.filter(row=>row.total>0).map(row=><li key={row.day} className="pb-2">
          <a className="inline-flex min-h-11 items-center text-emerald-200 underline"
            href={daySource(report.club,row).replace("#support-day","&supportGroup=orders#support-day")}>
            {date(row.day)} · Bản {row.revision} · {row.total.toLocaleString("vi-VN")} đơn
          </a>
          <p>Đăng ký {row.registrations} · Phòng {row.rooms} · Xe {row.rides} · F&B {row.meals}</p>
        </li>)}
      </ul>
    </details>}
  </section>;
}

type WorkSource = (data:unknown, club:string, day:string, revision:number) =>
  {ids:string[]; verified:Record<string,string>};
type WorkOptions = {peerSource?:(data:unknown,club:string,r:PeerRef)=>string|undefined; workSource?:WorkSource; onDenied?:()=>void};
type WorkDay = z.infer<typeof effortSchema>["days"][number];

function PeriodEffort({report,workSource,onDenied}:{report:z.infer<typeof schema>} & WorkOptions) {
  const [detail,setDetail]=useState<{day:string; value:"loading"|"failed"|{
    work:ReturnType<typeof verifyWork>; verified:Record<string,string>;
  }}>();
  const parsed=effortSchema.safeParse(report.effort);
  const missing=<p className="my-2 text-sm">Chưa đối chiếu được số đo thời gian cho cả kỳ.</p>;
  if(!parsed.success || report.metrics?.closed==null) return missing;
  const r=parsed.data;
  const revisions=new Map(report.sources.map(s=>[s.day,s.revision]));
  const complete=r.cases-r.missingTime-r.missingSample;
  if(r.from!==shift(report.from,-30) || r.until!==shift(report.from,-1) ||
    r.ai!==report.metrics.verified || r.cases-r.ai>report.metrics.closed ||
    (complete>0)!==(r.samples>0) ||
    r.days.some((d,i)=>revisions.get(d.day)!==d.revision || (i>0 && r.days[i-1].day>=d.day) ||
      !d.cases || d.ai+d.followups>d.cases || d.missingTime+d.missingSample>d.cases ||
      (d.savedSeconds===null)!==(d.missingTime+d.missingSample>0))) return missing;
  for(const key of ["cases","ai","followups","missingTime","missingSample"] as const) {
    if(r.days.reduce((n,d)=>n+BigInt(d[key]),0n)!==BigInt(r[key])) return missing;
  }
  if(!r.cases || complete!==r.cases) {
    if(r.savedSeconds!==null) return missing;
  } else if(r.savedSeconds===null ||
    r.days.reduce((n,d)=>n+BigInt(2*d.savedSeconds!),0n)!==BigInt(2*r.savedSeconds)) return missing;
  async function inspect(d:WorkDay) {
    if (!workSource || detail?.value==="loading") return;
    if (detail?.day===d.day && detail.value!=="failed") return setDetail(undefined);
    setDetail({day:d.day,value:"loading"});
    try {
      const {supabase}=await import("@/integrations/supabase/client");
      const scope={p_club:report.club,p_day:d.day,p_revision:d.revision};
      const source=await supabase.rpc("assistant_support_version" as never,scope as never);
      if (onDenied && (source.status===401 || source.status===403 || source.error?.code==="42501")) return onDenied();
      if (source.error) throw Error();
      const {ids,verified}=workSource(source.data,report.club,d.day,d.revision);
      if (ids.length!==d.cases || Object.keys(verified).length!==d.ai) throw Error();
      const response=await supabase.rpc("assistant_work_report" as never,
        {...scope,p_from:r.from,p_until:r.until} as never);
      if (onDenied && (response.status===401 || response.status===403 || response.error?.code==="42501")) return onDenied();
      if (response.error) throw Error();
      const work=verifyWork(response.data,{club:report.club,day:d.day,revision:d.revision,ids,verified},r.from,r.until);
      if (!work.sampleEvidence || work.savedSeconds!==d.savedSeconds ||
        work.cases.filter(c=>c.previous).length!==d.followups ||
        work.cases.filter(c=>!c.kind).length!==d.missingTime ||
        work.cases.filter(c=>c.kind && c.saved===null).length!==d.missingSample ||
        Object.keys(work.sampleEvidence).length>r.samples ||
        (r.days.length===1 && Object.keys(work.sampleEvidence).length!==r.samples)) throw Error();
      setDetail({day:d.day,value:{work,verified}});
    } catch {
      setDetail({day:d.day,value:"failed"});
    }
  }
  return <section aria-label="Thời gian tiết kiệm theo kỳ" className="my-3 space-y-1 rounded-xl border border-white/10 p-3 text-sm">
    <h4 className="font-semibold">Thời gian tiết kiệm theo kỳ</h4>
    {!r.cases ? <p>Không có phiếu đủ điều kiện.</p> : <>
      <strong className="block text-base">{periodDuration(r.savedSeconds)}</strong>
      <p>Đủ số đo {complete}/{r.cases} phiếu</p>
      <p>AI giải quyết {r.ai} · Nhân viên đóng {r.cases-r.ai}</p>
      {r.followups>0 && <p>{r.followups} phiếu tiếp nối chỉ trừ thời gian xử lý và sửa lại.</p>}
      {r.missingTime>0 && <p>Thiếu thời gian xử lý và sửa lại · {r.missingTime} phiếu</p>}
      {r.missingSample>0 && <p>Thiếu mẫu thủ công phù hợp · {r.missingSample} phiếu</p>}
      <p>Mẫu thủ công · {date(r.from)} – {date(r.until)} · {r.samples} mẫu riêng biệt</p>
      <details>
        <summary className="cursor-pointer py-2">Đối chiếu theo ngày có phiếu</summary>
        <p className="text-white/75">Các ngày dùng chung 30 ngày mẫu trước kỳ. Bản tin đã gửi giữ số đo lúc lập.</p>
        <ul className="max-h-64 overflow-auto">{r.days.map(d=><li key={d.day} className="border-t border-white/10 py-2">
          <a className="inline-flex min-h-11 items-center text-emerald-200 underline" id={"work-day-"+d.day} href={daySource(report.club,d)}>
            {date(d.day)} · Bản {d.revision} · {periodDuration(d.savedSeconds)}
          </a>
          <p>Đủ số đo {d.cases-d.missingTime-d.missingSample}/{d.cases} phiếu</p>
          {workSource && <button type="button" className="min-h-11 text-emerald-200 underline disabled:opacity-60"
            disabled={detail?.value==="loading"} aria-describedby={"work-day-"+d.day} aria-expanded={detail?.day===d.day} onClick={()=>inspect(d)}>
            {detail?.day!==d.day ? "Xem phiếu và mẫu" : detail.value==="loading" ? "Đang đối chiếu…" :
              detail.value==="failed" ? "Thử lại" : "Ẩn phiếu và mẫu"}
          </button>}
          {detail?.day===d.day && (detail.value==="failed"
            ? <p role="alert">Không khớp số liệu kỳ hoặc chưa tải được nguồn. Hãy tải lại báo cáo.</p>
            : detail.value!=="loading" && <div className="space-y-2 pb-3">
              <WorkCases report={detail.value.work} verified={detail.value.verified} missing="Chưa có số đo cho phiếu này" />
            </div>)}
        </li>)}</ul>
      </details>
    </>}
  </section>;
}

const micros=z.string().regex(/^(0|[1-9]\d{0,31})$/);
const intakeCostSchema=z.object({
  cases:measured,verified:measured,chatDays:measured,turns:measured,pending:measured,without:count,
  micros:micros.nullable(),verifiedMicros:micros.nullable(),days:z.array(z.string().date()).max(366),
});
function IntakeCosts({report}:{report:z.infer<typeof schema>}) {
  const parsed=intakeCostSchema.safeParse(report.intakeCosts);
  const missing=<p>Chưa đủ dữ liệu tính chi phí theo yêu cầu trong kỳ.</p>;
  if(!parsed.success || !report.intake) return missing;
  const r=parsed.data;
  const sources=new Map(report.sources.map(s=>[s.day,s]));
  if(r.cases!==report.intake.total || r.verified!==report.intake.verified ||
    r.chatDays>r.cases || r.days.length>r.chatDays || (r.days.length===0)!==(r.cases===0) ||
    r.days.some((d,i)=>!sources.has(d) || (i>0 && d<=r.days[i-1])) ||
    (!r.cases && r.turns>0) || r.pending>r.cases+r.turns ||
    (r.without===null ? !r.pending : r.without>r.cases) ||
    (r.micros===null)!==(r.pending>0 || r.cases===0) ||
    (!r.verified && r.verifiedMicros!==null) ||
    (r.verified && !r.pending && r.verifiedMicros===null) ||
    (r.verified===r.cases && r.verifiedMicros!==r.micros) ||
    (r.micros!==null && BigInt(r.verifiedMicros??0)>BigInt(r.micros))) return missing;
  function average(total:string|null,n:number,unit:string) {
    if(!n) return "Không áp dụng";
    if(total===null) return "Chờ đối soát";
    return usd((BigInt(total)+BigInt(n)/2n)/BigInt(n))+"/"+unit;
  }
  return <section aria-label="Chi phí theo yêu cầu trong kỳ" className="my-3 space-y-1 rounded-xl border border-white/10 p-3 text-sm tabular-nums">
    <h4 className="font-semibold">Chi phí theo yêu cầu trong kỳ</h4>
    <p>{r.chatDays} lượt hội thoại theo ngày · {average(r.micros,r.chatDays,"lượt")}</p>
    <p>{r.cases} yêu cầu · {average(r.micros,r.cases,"yêu cầu")}</p>
    <p>{r.verified} yêu cầu khách xác nhận AI giải quyết · {average(r.verifiedMicros,r.verified,"yêu cầu")}</p>
    <p>Không gọi model · {!r.cases?"Không áp dụng":r.without===null?"Chờ đối soát":
      r.without+"/"+r.cases+" ("+(r.without/r.cases).toLocaleString("vi-VN",{style:"percent",maximumFractionDigits:1})+")"}</p>
    <p className="text-white/75">Mỗi cuộc trò chuyện với một bot tính một lần mỗi ngày. Gồm yêu cầu mở trong kỳ và {r.turns} lượt hỏi tiếp liên kết trước khi kết thúc từng ngày. Chỉ tính chi phí model của từng nhóm.</p>
    {r.pending>0 && <p>{r.pending} lượt chờ đối soát</p>}
    {!!r.days.length && <details>
      <summary className="cursor-pointer py-3">Đối chiếu chi phí theo yêu cầu</summary>
      <p>Tổng nhóm · {r.micros===null?"Chờ đối soát":usd(BigInt(r.micros))}</p>
      <p>Nhóm khách xác nhận · {!r.verified?"Không áp dụng":r.verifiedMicros===null?"Chờ đối soát":usd(BigInt(r.verifiedMicros))}</p>
      <ul className="max-h-52 overflow-auto">{r.days.map(d=>{
        const s=sources.get(d)!;
        return <li key={d}><a className="inline-flex min-h-11 items-center text-emerald-200 underline" href={daySource(report.club,s)}>
          Tra yêu cầu · {date(d)} · Bản {s.revision}
        </a></li>;
      })}</ul>
    </details>}
  </section>;
}

const costTotals=z.object({
  calls:measured, settled:measured, overruns:measured, actual:micros.nullable(), held:micros,
});
const costSchema=costTotals.extend({
  currency:z.literal("USD"),unit:z.literal("micros"),
  groups:z.array(costTotals.extend({
    dept:z.enum(["concierge","owner","staff","marketing"]),
    model:z.string().regex(/^[A-Za-z0-9_./:-]{1,128}$/),
    days:z.array(z.string().date()).min(1).max(366),
  })),
});
type Totals=z.infer<typeof costTotals>;
function validCosts(r:Totals) {
  const pending=r.calls-r.settled;
  const actual=BigInt(r.actual??0),held=BigInt(r.held),limit=9007199254740991n;
  return r.overruns<=r.settled && pending>=0 && (r.actual===null)===(r.settled===0) &&
    actual>=2n*BigInt(r.overruns) && actual<=limit*BigInt(r.settled) &&
    held>=BigInt(pending) && held<=limit*BigInt(pending);
}
function CostFigures({row}:{row:Totals}) {
  return <>
    <p>{row.settled}/{row.calls} lượt đã đối soát</p>
    <p>Đã đối soát · {row.actual===null?"Chưa có lượt đối soát":usd(BigInt(row.actual))}</p>
    <p>Đang giữ · {usd(BigInt(row.held))}</p>
    {row.overruns>0 && <p className="text-amber-200">{row.overruns} lượt vượt dự toán</p>}
  </>;
}
function PeriodCosts({report}:{report:z.infer<typeof schema>}) {
  const parsed=costSchema.safeParse(report.modelCosts);
  const missing=<p className="my-2 text-sm">Chưa đủ dữ liệu để đối soát chi phí model cho cả kỳ.</p>;
  if(!parsed.success) return missing;
  const r=parsed.data;
  const sources=new Map(report.sources.map(s=>[s.day,s]));
  const key=(g:typeof r.groups[number])=>g.dept+":"+g.model;
  if(!validCosts(r) || new Set(r.groups.map(key)).size!==r.groups.length ||
    r.groups.some(g=>!validCosts(g) || g.days.length>g.calls ||
      g.days.some((day,i)=>!sources.has(day) || (i>0 && day<=g.days[i-1])))) return missing;
  for(const field of ["calls","settled","overruns","held","actual"] as const) {
    if(r.groups.reduce((n,g)=>n+BigInt(g[field]??0),0n)!==BigInt(r[field]??0)) return missing;
  }
  if(!r.calls) return <p className="my-2 text-sm">Không ghi nhận lượt gọi model trong kỳ.</p>;
  return <section aria-label="Chi phí model theo kỳ" className="my-3 space-y-1 rounded-xl border border-white/10 p-3 text-sm tabular-nums">
    <h4 className="font-semibold">Chi phí model theo kỳ</h4>
    <CostFigures row={r}/>
    <p className="text-white/75">Theo ngày giữ ngân sách và số liệu lúc lập từng bản ngày. Tiền đang giữ chưa tính vào chi phí đã đối soát. Chưa gồm hạ tầng.</p>
    {r.groups.map(g=><details key={key(g)} className="border-t border-white/10">
      <summary className="cursor-pointer break-all py-3">{names[g.dept]} · {g.model}</summary>
      <CostFigures row={g}/>
      <ul className="max-h-52 overflow-auto">{g.days.map(d=>{
        const source=sources.get(d)!;
        return <li key={d}><a className="inline-flex min-h-11 items-center text-emerald-200 underline" href={daySource(report.club,source)}>
          Tra lượt gọi · {date(d)} · Bản {source.revision}
        </a></li>;
      })}</ul>
    </details>)}
  </section>;
}

const servedSchema = z.object({
  total: measured, supportOnly: measured, lookupOnly: measured, both: measured,
  days: measured, ticket: measured, food: measured, journey: measured,
});
const foodGroup=z.object({
  sales:measured, reversals:measured, priorPeriodReversals:measured,
  afterCancellations:z.number().int().safe(),
}).refine(r=>r.reversals>=r.priorPeriodReversals && r.reversals-r.priorPeriodReversals<=r.sales &&
  r.sales-r.reversals===r.afterCancellations);
const foodPair=z.object({bot:foodGroup,assisted:foodGroup});
function PeriodFood({data}:{data:unknown}) {
  const parsed=foodPair.safeParse(data);
  if(!parsed.success) return <p className="my-2 text-sm">Chưa đủ chứng từ để đối soát F&B cho cả kỳ.</p>;
  const money=(n:number)=>n.toLocaleString("vi-VN")+" ₫";
  return <section aria-label="Doanh thu F&B theo kỳ" className="my-3 space-y-2 rounded-xl border border-white/10 p-3">
    <h4 className="font-semibold">Doanh thu F&B theo kỳ</h4>
    {(["bot","assisted"] as const).map(key=>{
      const row=parsed.data[key];
      return <div key={key} className="border-t border-white/10 pt-2 text-sm tabular-nums">
        <h5 className="font-medium">{key==="bot"?"Bot tạo":"Nhân viên tạo có AI hỗ trợ"}</h5>
        <p>Đã thu · {money(row.sales)}</p>
        <p>Giảm trừ do hủy · {money(row.reversals)}</p>
        <p className="pl-3 text-white/75">Đã thu trước kỳ · {money(row.priorPeriodReversals)}</p>
        <p className="font-semibold">Sau giảm trừ · {money(row.afterCancellations)}</p>
      </div>;
    })}
    <p className="text-sm text-white/75">Tính theo ngày thu và hủy. Khoản đã thu trước kỳ nằm trong số giảm trừ. Hoàn tiền cần chứng từ riêng. Xem mã đơn trong Nguồn theo ngày.</p>
  </section>;
}

const ref = z.object({day:z.string().date(),revision:measured.positive(),position:measured.positive()});
const peerRows=z.array(z.object({
  support:ref.extend({kind:z.enum(["answers","offers","clarifications","decisions"])}).strict().optional(),
  lookup:ref.extend({kind:z.enum(["ticket","food","journey"])}).strict().optional(),
}).strict().refine(row=>row.support || row.lookup));
type PeerRow=z.infer<typeof peerRows>[number];
export type PeerRef=NonNullable<PeerRow[keyof PeerRow]>;
const kinds={answers:"Trả lời",offers:"Đề nghị hỗ trợ",clarifications:"Hỏi thêm",decisions:"Quyết định",
  ticket:"Vé và ghế",food:"F&B",journey:"Hành trình"};
function peerEvidence(report:z.infer<typeof schema>,s:z.infer<typeof servedSchema>) {
  const parsed=peerRows.safeParse(report.servedSources);
  if(!parsed.success || parsed.data.length!==s.total) return;
  const versions=new Map(report.sources.map(x=>[x.day,x.revision]));
  const seen=new Set<string>();
  let support=0,lookup=0;
  const remaining={ticket:s.ticket,food:s.food,journey:s.journey};
  for(const row of parsed.data){
    if(row.support) support++;
    if(row.lookup){
      lookup++;
      if(--remaining[row.lookup.kind]<0 || row.lookup.position>s[row.lookup.kind]) return;
    }
    for(const r of [row.support,row.lookup]){
      if(!r) continue;
      const key=[r.day,r.kind,r.position].join("/");
      if(versions.get(r.day)!==r.revision || seen.has(key)) return;
      seen.add(key);
    }
  }
  if(support===s.supportOnly+s.both && lookup===s.lookupOnly+s.both) return parsed.data;
}
function PeerSources({rows,club,peerSource,onDenied}:{rows:PeerRow[];club:string} & WorkOptions){
  const [page,setPage]=useState(0);
  const [active,setActive]=useState<{index:number;ids?:string[];failed?:boolean}>();
  const loading=active && !active.ids && !active.failed;
  const size=20;
  async function inspect(index:number,refs:PeerRef[]){
    if(!peerSource || loading) return;
    if(active?.index===index && active.ids) return setActive(undefined);
    setActive({index});
    try{
      const {supabase}=await import("@/integrations/supabase/client");
      const days=new Map<string,unknown>();
      const ids=[];
      for(const r of refs){
        if(!days.has(r.day)){
          const {data,error,status}=await supabase.rpc("assistant_support_version" as never,
            {p_club:club,p_day:r.day,p_revision:r.revision} as never);
          if(onDenied && (status===401 || status===403 || error?.code==="42501")) return onDenied();
          if(error) throw error;
          days.set(r.day,data);
        }
        const id=peerSource(days.get(r.day),club,r);
        if(!id) throw Error();
        ids.push(id);
      }
      setActive({index,ids});
    }catch{setActive({index,failed:true});}
  }
  function move(next:number){setActive(undefined);setPage(next);}
  return <details>
    <summary className="cursor-pointer py-3">Đối chiếu từng tài khoản</summary>
    <p className="text-sm">Mỗi dòng đại diện một tài khoản trong kỳ. Hai nguồn trên cùng dòng chỉ tính một lần.</p>
    <ol key={page} className="max-h-80 overflow-auto">
      {rows.slice(page*size,(page+1)*size).map((row,i)=>{
        const index=page*size+i;
        const refs=[row.support,row.lookup].filter((x):x is PeerRef=>!!x);
        const detail=active?.index===index ? active : undefined;
        return <li key={index} className="border-t border-white/10 py-2 text-sm">
          <strong>{index+1}. {refs.length===2?"Cả hai":row.support?"Chỉ CSKH":"Chỉ tra cứu"}</strong>
          {refs.map((r,j)=><div key={r.kind}>
            <p>{kinds[r.kind]} · {date(r.day)} · Bản {r.revision}</p>
            {detail?.ids && <p className="break-all font-mono">{detail.ids[j]}</p>}
          </div>)}
          <button type="button" className="min-h-11 text-emerald-200 underline" disabled={!!loading}
            aria-expanded={!!detail?.ids} onClick={()=>inspect(index,refs)}>
            {detail?.ids?"Ẩn mã sự kiện":detail?.failed?"Thử lại":detail?"Đang tải…":"Xem mã sự kiện"}
          </button>
          {detail?.failed && <p role="alert">Chưa xác minh được nguồn của tài khoản này.</p>}
        </li>;
      })}
    </ol>
    {rows.length>size && <div className="flex items-center justify-between">
      <button type="button" disabled={!!loading || !page} onClick={()=>move(page-1)}>Trước</button>
      <span>{page+1}/{Math.ceil(rows.length/size)}</span>
      <button type="button" disabled={!!loading || (page+1)*size>=rows.length} onClick={()=>move(page+1)}>Sau</button>
    </div>}
  </details>;
}
function Served({report,peerSource,onDenied}:{report:z.infer<typeof schema>} & WorkOptions) {
  const data=report.served,contacts=report.metrics?.contacts??null,days=report.sources.length;
  const value = servedSchema.safeParse(data);
  const missing = <p className="my-2 text-sm">Chưa đủ dữ liệu để đối chiếu tài khoản đã có phản hồi.</p>;
  if (!value.success || contacts===null) return missing;
  const s = value.data;
  const receipts = s.ticket+s.food+s.journey;
  if (s.total!==s.supportOnly+s.lookupOnly+s.both || s.supportOnly+s.both>contacts ||
      !Number.isSafeInteger(receipts) || s.days<1 || s.days>days || s.days>receipts ||
      s.lookupOnly+s.both<1 || s.lookupOnly+s.both>receipts) return missing;
  const rows=peerEvidence(report,s);
  const n = (v:number)=>v.toLocaleString("vi-VN");
  return <section aria-label="Tài khoản Telegram trong kỳ" className="my-3 rounded-xl border border-white/10 p-3">
    <strong>{n(s.total)} tài khoản Telegram đã có phản hồi</strong>
    <p>Chỉ CSKH {n(s.supportOnly)} · Chỉ tra cứu {n(s.lookupOnly)} · Cả hai {n(s.both)}</p>
    <p>Tra cứu riêng · Vé {n(s.ticket)} · Món {n(s.food)} · Hành trình {n(s.journey)}</p>
    <p className="text-sm">Có biên nhận tra cứu trong {s.days}/{days} ngày.
      {s.days<days && " Những ngày còn lại chưa xác định được số lượt tra cứu."}</p>
    <p className="text-sm">Mỗi tài khoản tính một lần trong kỳ. Telegram đã nhận tin, chưa biết khách đã đọc hay chưa.</p>
    {peerSource && (rows ? <PeerSources rows={rows} club={report.club} peerSource={peerSource} onDenied={onDenied}/>
      : <p>Chưa đối chiếu được nguồn từng tài khoản.</p>)}
  </section>;
}

function Intake({data}:{data:z.infer<typeof intakeSchema>}) {
  const rows = [
    ["AI giải quyết có xác nhận", data.verified],
    ["Đã chuyển nhân viên", data.staff],
    ["Còn mở phía AI", data.open],
    ["Chưa phân loại", data.unknown],
  ] as const;
  const rate = new Intl.NumberFormat("vi-VN",{style:"percent", maximumFractionDigits:1});
  return <section className="my-3 rounded-xl bg-emerald-300/10 p-3">
    <strong>{data.total.toLocaleString("vi-VN")} yêu cầu độc lập qua Telegram</strong>
    {data.total > 0 && <>
      <p className="text-sm">Tính theo kết quả lúc 06:00 sau từng ngày tiếp nhận. Tỷ lệ tính trên tổng yêu cầu trong kỳ.</p>
      <dl>{rows.map(([label,n])=><div key={label} className="flex flex-wrap justify-between gap-2 py-1">
        <dt>{label}</dt><dd>{n.toLocaleString("vi-VN")} ({rate.format(n/data.total)})</dd>
      </div>)}</dl>
    </>}
  </section>;
}
const reopenSchema = z.object({
  eligible: measured, reopened: measured, unobserved: measured,
}).refine(v => v.reopened <= v.eligible);

function StaffReopen({data}:{data:unknown}) {
  const result = reopenSchema.safeParse(data);
  if (!result.success) return <p className="my-2 text-sm">Chưa đủ dữ liệu mở lại phiếu cho cả kỳ.</p>;
  const {eligible,reopened,unobserved} = result.data;
  const rate = new Intl.NumberFormat("vi-VN",{style:"percent",maximumFractionDigits:1});
  return <section className="my-3 rounded-xl border border-white/10 p-3">
    <strong>{eligible
      ? `Mở lại trong 7 ngày · ${reopened.toLocaleString("vi-VN")}/${eligible.toLocaleString("vi-VN")} (${rate.format(reopened/eligible)})`
      : "Không có phiếu đủ điều kiện tính tỷ lệ mở lại."}</strong>
    <p className="text-sm">Tính trên các phiếu gốc do nhân viên đóng lần đầu, kết thúc 168 giờ theo dõi trong kỳ.</p>
    {unobserved > 0 && <p className="text-sm">{unobserved.toLocaleString("vi-VN")} phiếu không đủ dữ liệu theo dõi, đã loại khỏi mẫu.</p>}
  </section>;
}

const date = (day: string) => day.split("-").reverse().join("/");

export default function OwnerSupportDayPeriod({club,day,onDenied,workSource,peerSource}:{club:string;day:string} & WorkOptions) {
  const [report,setReport] = useState<z.infer<typeof schema>>();
  const [busy,setBusy] = useState(false);
  const [failed,setFailed] = useState(false);
  const [from,setFrom] = useState(day.slice(0,8)+"01");
  const [until,setUntil] = useState(day);
  const span = (Date.parse(until)-Date.parse(from))/86400000;
  const valid = span>=0 && span<=365 && from>="0001-01-01" && until<="9999-12-31";
  function edit(setDate:(value:string)=>void, value:string) {
    setReport(undefined);
    setFailed(false);
    setDate(value);
  }
  async function load(period:"week"|"month"|"range") {
    const custom = period==="range";
    if (busy || (custom && !valid)) return;
    const end = custom ? until : day;
    setBusy(true);
    setReport(undefined);
    setFailed(false);
    try {
      const {supabase} = await import("@/integrations/supabase/client");
      const {data,error,status} = await supabase.rpc("assistant_owner_period" as never,
        {p_club:club,p_day:end,p_period:custom ? "from:"+from : period} as never);
      if (onDenied && (status===401 || status===403 || error?.code==="42501")) return onDenied();
      if (error) throw error;
      const value = schema.parse(data);
      const start = new Date((custom ? from : day)+"T00:00:00Z");
      if (period==="month") start.setUTCDate(1);
      else if (period==="week") start.setUTCDate(start.getUTCDate()-(start.getUTCDay()+6)%7);
      if (value.club!==club || value.until!==end || value.period!==period ||
          value.from!==start.toISOString().slice(0,10) || value.sources.at(-1)?.day!==end ||
          value.sources.some((s,i)=>Date.parse(s.day)!==start.getTime()+i*86400000 ||
            (value.metrics!==null && s.revision===null))) throw Error();
      const {intake,metrics} = value;
      if (intake && (!metrics || metrics.verified===null || metrics.opened===null ||
        intake.verified>metrics.verified || intake.staff>metrics.opened ||
        intake.total!==intake.verified+intake.staff+intake.open+intake.unknown)) throw Error();
      setReport(value);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  const missing=report?.sources.filter(s=>s.revision===null) ?? [];
  return <details className="rounded-xl border border-white/10 p-3">
    <summary className="cursor-pointer py-2 font-semibold">Tổng hợp CSKH theo kỳ</summary>
    <p className="text-sm">Tuần và tháng tính đến hết ngày {date(day)}. Mỗi ngày dùng bản mới nhất.</p>
    <div className="my-2 flex flex-wrap gap-2">
      {(["week","month"] as const).map(p=><button type="button" key={p} disabled={busy}
        className="min-h-11 rounded-xl border border-emerald-300/40 px-3 disabled:opacity-50"
        onClick={()=>load(p)}>{p==="week"?"Từ thứ Hai":"Từ ngày đầu tháng"}</button>)}
    </div>
    <fieldset disabled={busy} className="my-3 min-w-0 space-y-2">
      <legend className="text-sm font-semibold">Khoảng ngày tùy chọn</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="grid min-w-0 gap-1 text-sm">Từ ngày
          <input className="min-h-11 w-full min-w-0 rounded-xl border border-white/20 bg-black/20 px-3 [color-scheme:dark]"
            type="date" value={from} onChange={e=>edit(setFrom,e.target.value)}/>
        </label>
        <label className="grid min-w-0 gap-1 text-sm">Đến ngày
          <input className="min-h-11 w-full min-w-0 rounded-xl border border-white/20 bg-black/20 px-3 [color-scheme:dark]"
            type="date" value={until} onChange={e=>edit(setUntil,e.target.value)}/>
        </label>
      </div>
      {!valid && <p className="text-sm text-amber-200">
        {!from || !until ? "Chọn đủ hai ngày." : span<0 ? "Ngày kết thúc phải từ ngày bắt đầu trở đi." : "Chọn tối đa 366 ngày."}
      </p>}
      <button type="button" disabled={!valid || busy} onClick={()=>load("range")}
        className="min-h-11 rounded-xl bg-emerald-300 px-4 font-semibold text-emerald-950 disabled:opacity-50">
        Xem kỳ đã chọn
      </button>
    </fieldset>
    {busy && <p>Đang tổng hợp…</p>}
    {failed && <p role="alert">Chưa xác minh được báo cáo theo kỳ.</p>}
    {report && <>
      <strong>{date(report.from)} – {date(report.until)}</strong>
      {report.metrics && <Served report={report} peerSource={peerSource} onDenied={onDenied}/>}
      {report.metrics && <PeriodOrders report={report}/>}
      {report.metrics && (report.intake ? <Intake data={report.intake}/> :
        <p className="my-2 text-sm">Chưa đủ dữ liệu để tính yêu cầu độc lập qua Telegram cho cả kỳ.</p>)}
      {report.metrics && <StaffReopen data={report.staffReopen7}/>}
      {report.metrics && <PeriodEffort report={report} workSource={workSource} onDenied={onDenied}/>}
      {report.metrics && report.intake && <IntakeCosts report={report}/>}
      {report.metrics && <PeriodCosts report={report}/>}
      {report.metrics && <PeriodFood data={report.foodRevenue}/>}
      {report.metrics ? <dl>{keys.map(k=><div key={k} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 border-b border-white/10 py-2">
        <dt>{labels[k]}</dt><dd>{report.metrics?.[k]?.toLocaleString("vi-VN") ?? "Chưa có dữ liệu"}</dd>
      </div>)}</dl> : <p className="max-h-44 overflow-auto text-amber-200">{missing.length
        ? "Thiếu báo cáo ngày " + missing.map(s=>date(s.day)).join(", ")
        : "Kỳ báo cáo có mốc thời gian không khớp. Cần kiểm tra từng ngày."}</p>}
      <details><summary className="cursor-pointer py-2">Nguồn theo ngày</summary>
        <ul className="max-h-64 overflow-auto">{report.sources.map(s=><li key={s.day}>
          {s.revision===null ? <span>{date(s.day)} · Thiếu báo cáo</span> :
            <a className="inline-flex min-h-11 items-center text-emerald-200 underline"
              href={daySource(club,s)}>
              {date(s.day)} · Bản {s.revision}
            </a>}
        </li>)}</ul>
      </details>
    </>}
  </details>;
}
