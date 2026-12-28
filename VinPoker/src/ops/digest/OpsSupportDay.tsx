import { feedbackSchema, RegistrationSources, registrationSchema, bookings, foodSchema, PaidSeats, BookingSummary, FoodSummary } from "./OwnerSupportDayOrders";
import { useState } from "react";
import { z } from "zod";
import { useOpsAuth } from "@/ops/auth/OpsAuthProvider";
import Bundles from "./OwnerSupportDayBundles";

const count = z.number().int().nonnegative().safe();
const ids = z.array(z.string().uuid());
const events = z.array(z.string().regex(/^[1-9][0-9]{0,15}:[0-9]{1,16}$/));
const stamp = z.string().datetime({offset:true});
const labels = {
  opened: "Phiếu mới", closed: "Phiếu đã đóng",
  waiting: "Chờ nhân viên nhận", assigned: "Đang xử lý",
};
const keys = Object.keys(labels) as (keyof typeof labels)[];
const snapshot = z.object({
  day:z.string(), revision:count.positive(), timezone:z.string().min(1), start:stamp, endExclusive:stamp,
  activity:z.object({contacts:events, answers:events}).optional(),
  opened:count, closed:count, waiting:count, assigned:count, backlog:count,
  sources:z.object({opened:ids,closed:ids,waiting:ids,assigned:ids}),
  bundles:z.unknown().optional(),
  feedback:feedbackSchema.optional(),
  bookings:bookings.optional(),
  food:foodSchema.optional(),
  registrations:registrationSchema.optional(),
}).refine(r => Date.parse(r.start)<Date.parse(r.endExclusive) &&
  keys.every(k=>r.sources[k].length===r[k] && new Set(r.sources[k]).size===r[k]) &&
  r.backlog===r.waiting+r.assigned && new Set([...r.sources.waiting,...r.sources.assigned]).size===r.backlog &&
  (!r.activity || [r.activity.contacts,r.activity.answers].every(list=>new Set(list).size===list.length)));

type Props = {club:string; day:string};
export default function OpsSupportDay({club,day}:Props) {
  const {user,loading,verificationRevision}=useOpsAuth();
  if (!user || loading) return null;
  return <Report key={JSON.stringify([user.id,verificationRevision,club,day])} club={club} day={day}/>;
}
function Report({club,day}:Props) {
  const [report,setReport]=useState<z.infer<typeof snapshot>>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function read(){
    setReport(undefined);
    setError("");
    setBusy(true);
    try {
      const {opsClient}=await import("@/integrations/supabase/opsClient");
      const response=await opsClient.rpc("assistant_owner_support" as never,{p_club:club,p_day:day} as never);
      if(response.error?.code==="42501") return setError("Chỉ chủ CLB có quyền xem báo cáo này.");
      if(response.error) throw Error();
      const value=snapshot.parse(response.data);
      if(value.day!==day) throw Error();
      setReport(value);
    } catch {
      setError("Chưa xác minh được báo cáo CSKH cho ngày đã chọn.");
    } finally { setBusy(false); }
  }
  return <section className="mx-auto my-4 max-w-3xl space-y-3 rounded-2xl border border-emerald-300/20 bg-[#07100c] p-4 text-white">
    <h2 className="font-semibold">Chăm sóc khách hàng · {day}</h2>
    <button type="button" disabled={busy} onClick={read} className="min-h-11 rounded-xl bg-emerald-300 px-4 font-semibold text-emerald-950">
      {busy?"Đang tải…":"Xem báo cáo CSKH"}
    </button>
    {error && <p role="alert">{error}</p>}
    {report && <>
      <p>Bản {report.revision} · Còn tồn {report.backlog} phiếu</p>
      {([...keys.map(k=>[labels[k],report.sources[k]] as const),
        ["Tài khoản Telegram tương tác",report.activity?.contacts] as const,
        ["Trả lời từ kho tri thức",report.activity?.answers] as const,
        ["Khách xác nhận đã giải quyết",report.feedback?.resolved] as const,
        ["Khách báo chưa giải quyết",report.feedback?.unresolved] as const,
      ]).map(([label,refs])=><details key={label} className="border-t border-white/10">
        <summary className="cursor-pointer py-3"><strong className="float-right pl-2 tabular-nums">{refs?.length ?? "—"}</strong><span>{label}</span></summary>
        <ul className="max-h-44 overflow-auto break-all text-xs">{refs?.map(ref=><li key={ref}>{ref}</li>)}</ul>
      </details>)}
      <h3 className="pt-3 font-semibold">Đăng ký giải</h3>
      {report.registrations ? <>
        <p className="text-xs">Tính cả lượt đã hủy. Khoản thu tính đến 06:00 hôm sau, chưa trừ hoàn tiền.</p>
        <RegistrationSources value={report.registrations} />
        <PaidSeats registrations={report.registrations} zone={report.timezone}/>
      </> : <p>Chưa có dữ liệu đăng ký</p>}
      <h3 className="pt-3 font-semibold">Đặt dịch vụ qua bot</h3>
      {report.bookings ? <BookingSummary value={report.bookings}/> : <p>Chưa có dữ liệu đặt dịch vụ</p>}
      <h3 className="pt-3 font-semibold">F&amp;B</h3>
      {report.food ? <FoodSummary food={report.food}/> : <p>Chưa có dữ liệu gọi món</p>}
      <Bundles value={report.bundles} start={report.start} end={report.endExclusive} zone={report.timezone}/>
    </>}
  </section>;
}
