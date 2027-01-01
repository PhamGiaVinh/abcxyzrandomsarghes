import { z } from "zod";

const ids = z.array(z.string().uuid());
const events = z.array(z.string().regex(/^[1-9][0-9]{0,15}:[0-9]{1,16}$/));
const campaign = z.object({accepted:ids,accounts:ids,responded:ids});
function validCampaign(c: z.infer<typeof campaign>) {
    const sent=new Set(c.accepted);
    return sent.size===c.accepted.length && c.responded.length<=c.accounts.length &&
      Boolean(c.accounts.length)===Boolean(sent.size) &&
      [c.accounts,c.responded].every(list=>new Set(list).size===list.length && list.every(id=>sent.has(id)));
}

export const reachFields = {
  campaignRegistrations: z.unknown().optional(),
  privateCampaigns: campaign.refine(validCampaign).optional(),
  privateFollowup: z.array(campaign.extend({
    day: z.string().date(), complete: z.boolean(),
  }).refine(c => c.accounts.length > 0 && validCampaign(c))).max(8).optional(),
  telegramReach: z.object({
    privatePeers: events,
    privateReplies: events,
    channelPosts: ids,
  }).refine(r => {
    const sent = new Set(r.privateReplies);
    return sent.size === r.privateReplies.length &&
      new Set(r.channelPosts).size === r.channelPosts.length &&
      new Set(r.privatePeers).size === r.privatePeers.length &&
      Boolean(sent.size) === Boolean(r.privatePeers.length) &&
      r.privatePeers.every(id => sent.has(id));
  }).optional(),
};
const reachSchema = z.object(reachFields);

export function validFollowup(report: z.infer<typeof reachSchema> & {day?: string}) {
  if (!report.privateFollowup) return true;
  if (!report.privateCampaigns || !report.day) return false;
  const seen = new Set(report.privateCampaigns.accepted);
  let previous = report.day;
  return report.privateFollowup.every(c => {
    const age = (Date.parse(report.day!) - Date.parse(c.day)) / 86400000;
    if (c.day >= previous || !(age >= 1 && age <= 8) || c.accepted.some(id => seen.has(id))) return false;
    c.accepted.forEach(id => seen.add(id));
    previous = c.day;
    return true;
  });
}

const pairs=z.array(z.object({response:z.string().uuid(),orders:ids.min(1)}).strict());
type DayOrders={created?:string[];reentries?:string[]};
function CampaignRegistrations({raw,responded,registrations}:{
  raw:unknown;responded:string[];registrations?:DayOrders;
}){
  const rows=pairs.safeParse(raw).data;
  const orders=rows?.flatMap(x=>x.orders)??[];
  const daily=new Set(registrations?.created), replies=new Set(responded), repeats=new Set(registrations?.reentries);
  const reentries=orders.filter(id=>repeats.has(id)).length;
  const valid=registrations?.created && registrations.reentries && rows && new Set(rows.map(x=>x.response)).size===rows.length &&
    rows.every(x=>replies.has(x.response)) && orders.every(id=>daily.has(id)) && new Set(orders).size===orders.length;
  return <section className="space-y-1 border-t border-white/10 pt-2" aria-label="Đăng ký sau phản hồi chiến dịch">
    {!valid?<p>Chưa đủ căn cứ ghép phản hồi với đăng ký.</p>:!responded.length?
      <p>Không áp dụng vì chưa có tài khoản phản hồi.</p>:<>
      <p className="font-semibold">Có đăng ký sau phản hồi · {rows.length}/{responded.length} tài khoản · {(rows.length/responded.length).toLocaleString("vi-VN",{style:"percent",maximumFractionDigits:1})}</p>
      <p>{orders.length} lượt đăng ký · {orders.length-reentries} lần đầu · {reentries} đăng ký lại</p>
      <p className="text-sm">Mọi kênh, kể cả lượt đã hủy. Mỗi tài khoản tính một lần từ sau phản hồi đầu tiên đến hết ngày gửi, trong thời gian còn liên kết và đồng ý. Chưa xác định tác động của chiến dịch.</p>
      {rows.length>0 && <details>
        <summary className="cursor-pointer py-2">Xem phản hồi và đăng ký liên quan</summary>
        <ul className="max-h-60 divide-y divide-white/10 overflow-auto break-all text-sm">
          {rows.map(x=><li key={x.response} className="py-2">
            <p>Lượt gửi có phản hồi · {x.response}</p>
            {x.orders.map(id=><p key={id}>{repeats.has(id)?"Đăng ký lại":"Đăng ký mới"} · {id}</p>)}
          </li>)}
        </ul>
      </details>}
    </>}
  </section>;
}

export default function OwnerReach(report: z.infer<typeof reachSchema> & {registrations?:DayOrders}) {
  return (
    <section className="space-y-2 border-t border-white/10 pt-3">
      <h3 className="font-semibold">Telegram · Tin riêng và bài đăng</h3>
      {report.privateCampaigns ? <div tabIndex={-1} data-morning="campaign" role="region" aria-label="Chiến dịch gửi riêng" className="scroll-mt-24 space-y-2 rounded-xl border border-white/10 p-3">
        <h4 className="font-semibold">Chiến dịch gửi riêng</h4>
        <p>{report.privateCampaigns.accepted.length} tin được Telegram xác nhận gửi · {report.privateCampaigns.accounts.length} tài khoản VinPoker</p>
        <p>Phản hồi trực tiếp · {report.privateCampaigns.responded.length} tài khoản · {report.privateCampaigns.accounts.length
          ? (report.privateCampaigns.responded.length/report.privateCampaigns.accounts.length).toLocaleString("vi-VN",{style:"percent",maximumFractionDigits:1})
          : "Chưa tính được tỷ lệ"}</p>
        <p className="text-sm">Mỗi tài khoản tính một lần cho các chiến dịch gửi trong ngày. Tính trả lời trực tiếp hoặc bấm 👍 trước 06:00 hôm sau.</p>
        <CampaignRegistrations raw={report.campaignRegistrations} registrations={report.registrations} responded={report.privateCampaigns.responded} />
        {(["accepted","accounts","responded"] as const).map(key=>report.privateCampaigns![key].length>0 &&
          <details key={key}>
            <summary className="cursor-pointer py-2">{({accepted:"Mã lượt gửi",accounts:"Lượt gửi đầu tiên mỗi tài khoản",responded:"Lượt gửi có phản hồi đầu tiên"})[key]}</summary>
            <ul className="max-h-40 overflow-auto break-all text-xs">
              {report.privateCampaigns![key].map(id=><li key={id}>{id}</li>)}
            </ul>
          </details>)}
      </div> : <p>Bản này chưa có số liệu chiến dịch gửi riêng.</p>}
      {report.privateFollowup && report.privateFollowup.length > 0 && (
        <div className="space-y-2 rounded-xl border border-white/10 p-3">
          <h4 className="font-semibold">Phản hồi trong 7 ngày theo ngày gửi</h4>
          <p className="text-sm">Mỗi ngày gửi, tính tỷ lệ tài khoản trả lời hoặc bấm 👍 trong 168 giờ kể từ lúc gửi. Số liệu cập nhật đến khi chốt báo cáo. Một tài khoản có thể xuất hiện ở nhiều ngày.</p>
          {report.privateFollowup.map(c => (
            <details key={c.day}>
              <summary className="cursor-pointer border-t border-white/10 py-3">
                {c.day} · {c.responded.length}/{c.accounts.length} tài khoản · {(c.responded.length / c.accounts.length).toLocaleString("vi-VN", {style:"percent", maximumFractionDigits:1})}
                <span className="mt-1 block text-sm text-emerald-100/80">{c.complete ? "Đủ 7 ngày" : "Đang theo dõi"}</span>
              </summary>
              <ul className="max-h-44 space-y-2 overflow-auto break-all text-xs leading-5">
                {c.responded.map(id => <li key={"reply"+id}>Phản hồi đầu tiên · {id}</li>)}
                {c.accounts.map(id => <li key={"first"+id}>Lần gửi đầu tiên · {id}</li>)}
                {c.accepted.map(id => <li key={id}>Lượt gửi thành công · {id}</li>)}
              </ul>
            </details>
          ))}
        </div>
      )}
      {report.telegramReach ? <>
        <p className="text-sm text-emerald-100/80">
          Tính theo thời điểm Telegram xác nhận gửi. Một tài khoản chỉ tính một lần trong ngày.
          Chưa có dữ liệu đọc tin hoặc số người xem bài đăng.
        </p>
        {([
          ["Tài khoản được bot trả lời riêng", report.telegramReach.privatePeers],
          ["Tin trả lời riêng đã gửi", report.telegramReach.privateReplies],
          ["Bài tiếp thị đã đăng lên nhóm hoặc kênh", report.telegramReach.channelPosts],
        ] as const).map(([label, refs]) => (
          <details key={label}>
            <summary className="cursor-pointer py-2">{label} · {refs.length}</summary>
            <ul className="max-h-44 overflow-auto break-all text-xs">
              {refs.map(ref => <li key={ref}>{ref}</li>)}
            </ul>
          </details>
        ))}
      </> : <p>Bản này chưa có thống kê gửi tin Telegram.</p>}
    </section>
  );
}
