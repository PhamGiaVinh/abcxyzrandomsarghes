import { useState } from "react";
import { z } from "zod";

const labels = {
  contacts: "Tài khoản Telegram riêng biệt",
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
  intake: intakeSchema.optional(),
  staffReopen7: z.unknown(),
  club: z.string(), period: z.enum(["week","month"]), from: z.string().date(), until: z.string().date(),
  sources: z.array(z.object({day:z.string().date(), revision:z.number().int().positive().nullable()})).min(1).max(31),
  metrics: z.object({
    contacts:count, answers:count, verified:count, opened:count, closed:count, backlog:count,
    registrations:count, rooms:count, rides:count, meals:count,
  }).nullable(),
});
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

export default function OwnerSupportDayPeriod({club,day,onDenied}:{club:string;day:string;onDenied?:()=>void}) {
  const [report,setReport] = useState<z.infer<typeof schema>>();
  const [busy,setBusy] = useState(false);
  const [failed,setFailed] = useState(false);
  async function load(period:"week"|"month") {
    setBusy(true);
    setReport(undefined);
    setFailed(false);
    try {
      const {supabase} = await import("@/integrations/supabase/client");
      const {data,error,status} = await supabase.rpc("assistant_owner_period" as never,
        {p_club:club,p_day:day,p_period:period} as never);
      if (onDenied && (status===401 || status===403 || error?.code==="42501")) return onDenied();
      if (error) throw error;
      const value = schema.parse(data);
      const start = new Date(day+"T00:00:00Z");
      if (period==="month") start.setUTCDate(1);
      else start.setUTCDate(start.getUTCDate()-(start.getUTCDay()+6)%7);
      if (value.club!==club || value.until!==day || value.period!==period ||
          value.from!==start.toISOString().slice(0,10) || value.sources.at(-1)?.day!==day ||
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
    <summary className="cursor-pointer py-2 font-semibold">Tổng hợp CSKH theo tuần và tháng</summary>
    <p className="text-sm">Đến hết ngày {date(day)}, theo bản mới nhất của từng ngày vận hành.</p>
    <div className="my-2 flex flex-wrap gap-2">
      {(["week","month"] as const).map(p=><button type="button" key={p} disabled={busy}
        className="min-h-11 rounded-xl border border-emerald-300/40 px-3 disabled:opacity-50"
        onClick={()=>load(p)}>{p==="week"?"Từ thứ Hai":"Từ ngày đầu tháng"}</button>)}
    </div>
    {busy && <p>Đang tổng hợp…</p>}
    {failed && <p role="alert">Chưa xác minh được báo cáo theo kỳ.</p>}
    {report && <>
      <strong>{date(report.from)} – {date(report.until)}</strong>
      {report.metrics && (report.intake ? <Intake data={report.intake}/> :
        <p className="my-2 text-sm">Chưa đủ dữ liệu để tính yêu cầu độc lập qua Telegram cho cả kỳ.</p>)}
      {report.metrics && <StaffReopen data={report.staffReopen7}/>}
      {report.metrics ? <dl>{keys.map(k=><div key={k} className="flex flex-wrap justify-between gap-2 border-b border-white/10 py-2">
        <dt>{labels[k]}</dt><dd>{report.metrics?.[k]?.toLocaleString("vi-VN") ?? "Chưa có dữ liệu"}</dd>
      </div>)}</dl> : <p className="text-amber-200">{missing.length
        ? "Thiếu báo cáo ngày " + missing.map(s=>date(s.day)).join(", ")
        : "Kỳ báo cáo có mốc thời gian không khớp. Cần kiểm tra từng ngày."}</p>}
      <details><summary className="cursor-pointer py-2">Nguồn theo ngày</summary>
        <ul>{report.sources.map(s=><li key={s.day}>{date(s.day)} · {s.revision===null?"Thiếu báo cáo":"Bản "+s.revision}</li>)}</ul>
      </details>
    </>}
  </details>;
}
