import { LanguageQuality, qualityMatchesSources, qualitySchema } from "./OwnerSupportDayQuality";
import { Timing, timingSchema, timingMatchesSources } from "./OwnerSupportDayTiming";
import { Invitations, invitationSchema } from "./OwnerSupportDayInvitations";
import ReplyDelivery from "./OwnerSupportDayReplyDelivery";
import { SnapshotCosts } from "./OwnerSupportDaySnapshotCosts";
import OwnerReach, { reachFields, validFollowup } from "./OwnerSupportDayReach";
import { effortLabel, kinds, levels, shift, verifyWork, type Props as WorkScope } from "./ownerWorkEvidence";
import { CustomerRatings, feedbackSchema, RegistrationSources, registrationSchema, bookings, foodSchema, PaidSeats, BookingSummary, FoodSummary } from "./OwnerSupportDayOrders";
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
  ...reachFields,
  replyDelivery: z.unknown().optional(),
  quality: qualitySchema.optional(),
  activity:z.object({contacts:events, answers:events, offers:events.optional(), clarifications:events.optional(), unconfirmed:events.optional()}).optional(),
  opened:count, closed:count, waiting:count, assigned:count, backlog:count,
  sources:z.object({opened:ids,closed:ids,waiting:ids,assigned:ids}),
  modelCosts:z.unknown().optional(),
  bundles:z.unknown().optional(),
  timing: timingSchema.optional(),
  invitations: invitationSchema.optional(),
  feedback:feedbackSchema.optional(),
  verifiedCases:z.record(ids.element,events.element).optional(),
  closedForRelink:ids.optional(),
  bookings:bookings.optional(),
  food:foodSchema.optional(),
  registrations:registrationSchema.optional(),
}).refine(r => Date.parse(r.start)<Date.parse(r.endExclusive) &&
  qualityMatchesSources(r.quality, r.activity) &&
  timingMatchesSources(r) &&
  keys.every(k=>r.sources[k].length===r[k] && new Set(r.sources[k]).size===r[k]) &&
  r.backlog===r.waiting+r.assigned && new Set([...r.sources.waiting,...r.sources.assigned]).size===r.backlog &&
  (r.closedForRelink ?? []).every(id=>r.sources.closed.includes(id)) &&
  Object.entries(r.verifiedCases ?? {}).every(([id,key])=>!r.sources.closed.includes(id) && r.feedback?.resolved.includes(key)) &&
  new Set(Object.values(r.verifiedCases ?? {})).size===Object.keys(r.verifiedCases ?? {}).length &&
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
      if(value.day!==day || !validFollowup(value)) throw Error();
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
      <p>{report.timezone} · Bản {report.revision} · Còn tồn {report.backlog} phiếu</p>
      {([...keys.map(k=>[labels[k],report.sources[k]] as const),
        ["Tài khoản Telegram tương tác",report.activity?.contacts] as const,
        ["Trả lời từ kho tri thức",report.activity?.answers] as const,
        ["Tin chưa xác nhận gửi thành công",report.activity?.unconfirmed] as const,
        ["Khách xác nhận đã giải quyết",report.feedback?.resolved] as const,
        ["Khách báo chưa giải quyết",report.feedback?.unresolved] as const,
      ]).map(([label,refs])=><details key={label} className="border-t border-white/10">
        <summary className="cursor-pointer py-3"><strong className="float-right pl-2 tabular-nums">{refs?.length ?? "—"}</strong><span>{label}</span></summary>
        <ul className="max-h-44 overflow-auto break-all text-xs">{refs?.map(ref=><li key={ref}>{ref}</li>)}</ul>
      </details>)}
      {report.timing && <Timing value={report.timing} />}
      {report.quality && <LanguageQuality quality={report.quality} />}
      <Invitations value={report.invitations} />
      <CustomerRatings feedback={report.feedback} />
      <ReplyDelivery value={report.replyDelivery} unconfirmed={report.activity?.unconfirmed} />
      <OwnerReach privateFollowup={report.privateFollowup} privateCampaigns={report.privateCampaigns} telegramReach={report.telegramReach} />
      <SnapshotCosts value={report.modelCosts} verified={report.verifiedCases}
        closed={report.sources.closed.filter(id=>!report.closedForRelink?.includes(id))}/>
      <Effort club={club} day={day} revision={report.revision} verified={report.verifiedCases}
        ids={[...report.sources.closed.filter(id=>!report.closedForRelink?.includes(id)),...Object.keys(report.verifiedCases ?? {})]}
        onDenied={()=>{setReport(undefined);setError("Chỉ chủ CLB có quyền xem báo cáo này.");}}/>
      <h3 className="pt-3 font-semibold">Đăng ký giải</h3>
      {report.registrations ? <>
        <p className="text-xs">Tính cả lượt đã hủy. Khoản thu tính đến 06:00 hôm sau, chưa trừ hoàn tiền.</p>
        <RegistrationSources value={report.registrations} />
        <PaidSeats scope={{club,day,revision:report.revision,read:async args=>{
          const {opsClient}=await import("@/integrations/supabase/opsClient");
          return opsClient.rpc("assistant_owner_paid_seats" as never,args as never);
        },onDenied:()=>{
          setReport(undefined);
          setError("Chỉ chủ CLB có quyền xem báo cáo này.");
        }}} registrations={report.registrations} zone={report.timezone}/>
      </> : <p>Chưa có dữ liệu đăng ký</p>}
      <h3 className="pt-3 font-semibold">Đặt dịch vụ qua bot</h3>
      {report.bookings ? <BookingSummary value={report.bookings}/> : <p>Chưa có dữ liệu đặt dịch vụ</p>}
      <h3 className="pt-3 font-semibold">F&amp;B</h3>
      {report.food ? <FoodSummary food={report.food}/> : <p>Chưa có dữ liệu gọi món</p>}
      <Bundles value={report.bundles} start={report.start} end={report.endExclusive} zone={report.timezone}/>
    </>}
  </section>;
}

function Effort(scope:WorkScope & {onDenied:()=>void}) {
  const {club,day,revision,ids,verified,onDenied}=scope;
  const [evidence,setEvidence]=useState<ReturnType<typeof verifyWork>>();
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  if (!ids.length) return <p>Chưa có phiếu đủ điều kiện đo thời gian.</p>;
  const from=shift(day,-30), until=shift(day,-1);
  async function read() {
    setBusy(true);
    setFailed(false);
    setEvidence(undefined);
    try {
      const {opsClient}=await import("@/integrations/supabase/opsClient");
      const {data,error}=await opsClient.rpc("assistant_work_report" as never,{
        p_club:club,p_day:day,p_revision:revision,p_from:from,p_until:until,
      } as never);
      if (error?.code==="42501") return onDenied();
      if (error) throw Error();
      setEvidence(verifyWork(data,scope,from,until));
    } catch {
      setFailed(true);
    } finally {setBusy(false);}
  }
  return <section className="space-y-2">
    <h3 className="pt-3 font-semibold">Thời gian nhân viên · Ước tính khi xem</h3>
    <p className="text-xs">So với trung vị xử lý thủ công từ {from} đến {until} cùng loại, ngôn ngữ và độ phức tạp. Đã trừ thời gian xử lý và sửa lại.</p>
    <button className="min-h-11 rounded-lg border border-emerald-300/40 px-3" type="button" disabled={busy} onClick={read}>
      {busy?"Đang đối soát…":"Xem thời gian xử lý"}
    </button>
    {failed && <p role="alert">Chưa đối soát được thời gian xử lý</p>}
    {evidence && <>
      <strong className="block">{effortLabel(evidence.savedSeconds)}</strong>
      <details>
        <summary className="cursor-pointer py-3">Đối chiếu {ids.length} phiếu</summary>
        {evidence.cases.map(c=><div key={c.id} className="break-all border-t border-white/10 py-2 text-sm">
          <p>{verified?.[c.id]?"AI · "+verified[c.id]:"Nhân viên"} · {c.id}</p>
          {c.previous && <p className="break-all">Tiếp nối phiếu {c.previous} · Chỉ trừ thời gian xử lý và sửa lại.</p>}
          {c.kind ? <p>{kinds[c.kind]} · {c.locale} · {levels[c.complexity!-1]} · Xử lý {c.handling} giây · Sửa lại {c.rework} giây</p> : <p>Thiếu số đo</p>}
          {c.samples ? <details>
            <summary className="cursor-pointer py-2">{c.previous ? "Mẫu tham khảo · " : ""}Trung vị {c.median} giây · {c.n} mẫu</summary>
            {c.samples.map(id => {
              const sample = evidence.sampleEvidence?.[id];
              return <div key={id} className="py-1">
                {sample && <p>{sample.day} · {sample.seconds} giây</p>}
                <p>{id}</p>
              </div>;
            })}
          </details> : <p>Chưa có mẫu đối chiếu</p>}
        </div>)}
      </details>
    </>}
  </section>;
}
