import { FoodOriginCheck } from "./OwnerSupportDayFoodSales";
import { useState } from "react";
import type { SupportDaySource } from "./OwnerSupportDay";
import { dailyTourGroups } from "./OwnerSupportDayOrders";
import { z } from "zod";
import type { OwnerDailyDigestReport } from "./ownerDailyDigestReadAdapter";

const id=z.string().uuid();
const amount=z.number().int().safe().nonnegative();
const registration=z.object({
  id,tour:id,entries:z.array(z.object({id,present:z.boolean()}).strict()),
  fees:z.object({rake:amount,service:amount,receipts:z.array(id).min(1)}).strict().nullable(),
}).strict();
const evidence=z.object({
  artifact:id,guests:z.array(z.array(registration).min(1)),
  finance:z.array(z.object({
    tour:id,buys:amount,waiting:amount,refunds:amount,unavailable:amount,
    rake:amount.nullable(),service:amount.nullable(),originReview:amount,
    bot:z.object({ids:z.array(id),rake:amount,service:amount}).strict().nullable(),
  }).strict()).optional(),
  staff:z.array(z.object({role:z.enum(["staff","dealer"]),shifts:z.array(id).min(1)}).strict()),
  food:z.array(z.object({id,paid:amount,cancelled:amount}).strict()).nullable(),
}).strict();

function unique(ids:string[]) {
  return new Set(ids).size===ids.length;
}

function verify(raw:unknown,data:OwnerDailyDigestReport) {
  const r=evidence.parse(raw);
  const regs=r.guests.flat();
  const entries=regs.flatMap(x=>x.entries);
  const present=r.guests.filter(group=>group.some(x=>x.entries.some(e=>e.present))).length;
  const fees=regs.flatMap(x=>x.fees?[x.fees]:[]);
  const service=data.snapshot!.serviceFee;
  if (r.artifact!==data.digestId || r.guests.length!==data.registrations || present!==data.attendance ||
    entries.length!==data.entries || !unique(regs.map(x=>x.id)) || !unique(entries.map(x=>x.id)) ||
    !unique(fees.flatMap(x=>x.receipts)) || r.staff.length!==data.staffCount ||
    !unique(r.staff.flatMap(x=>x.shifts.map(s=>x.role+s)))) throw Error("Operating source mismatch");
  if (data.rakeAmount===null || service===null) {
    if (fees.length || service!==null || data.rakeAmount!==null) throw Error("Partial fees");
  } else if (regs.length!==fees.length ||
    fees.reduce((s,x)=>s+BigInt(x.rake),BigInt(0))!==BigInt(data.rakeAmount) ||
    fees.reduce((s,x)=>s+BigInt(x.service),BigInt(0))!==BigInt(service)) throw Error("Fee mismatch");
  if (r.food===null ? data.fnbAmount!==null : data.fnbAmount===null || !unique(r.food.map(x=>x.id)) ||
    r.food.reduce((s,x)=>s+BigInt(x.paid)-BigInt(x.cancelled),BigInt(0))!==BigInt(data.fnbAmount))
    throw Error("Food mismatch");
  if (r.finance) {
    const tours=new Set(r.finance.map(x=>x.tour));
    if (tours.size!==r.finance.length || regs.some(x=>!tours.has(x.tour))) throw Error("Missing finance tour");
    for (const f of r.finance) {
      const rows=regs.filter(x=>x.tour===f.tour);
      const matches=(list:typeof rows,rake:number|null,fee:number|null)=>rake!==null && fee!==null &&
        list.every(x=>x.fees) && list.reduce((n,x)=>n+BigInt(x.fees!.rake),BigInt(0))===BigInt(rake) &&
        list.reduce((n,x)=>n+BigInt(x.fees!.service),BigInt(0))===BigInt(fee);
      if (!f.bot) continue;
      const ids=new Set(f.bot.ids);
      const bot=rows.filter(x=>ids.has(x.id));
      if (f.unavailable || f.waiting || f.originReview || f.buys!==rows.length || !matches(rows,f.rake,f.service) ||
        ids.size!==f.bot.ids.length || bot.length!==ids.size || !matches(bot,f.bot.rake,f.bot.service))
        throw Error("Finance source mismatch");
    }
  }
  return r;
}

const vnd=(n:number)=>n.toLocaleString("vi-VN")+" ₫";

function BotFeeDay({source}:{source:z.infer<typeof evidence>}) {
  const tours=source.finance;
  if (!tours?.length) return null;
  const missing=tours.filter(t=>!t.bot).length;
  if (missing) return <p className="text-amber-200">Chưa công bố tổng phí qua bot · {missing}/{tours.length} giải cần đối chiếu.</p>;
  // Only aggregate verified subsets from this revision. Guest groups span tournaments.
  const ids=new Set(tours.flatMap(t=>t.bot!.ids));
  if (!ids.size) return <p>Không có đăng ký qua bot trong nhóm phí đã đối chiếu của ngày.</p>;
  const guests=source.guests.map((group,i)=>({index:i+1,rows:group.filter(r=>ids.has(r.id))}))
    .filter(g=>g.rows.length);
  const present=guests.filter(g=>g.rows.some(r=>r.entries.some(e=>e.present))).length;
  const total=(field:"rake"|"service")=>tours.reduce((sum,t)=>sum+BigInt(t.bot![field]),BigInt(0))
    .toLocaleString("vi-VN")+" ₫";
  return <section aria-label="Phí qua bot theo ngày bắt đầu giải" className="my-3 border-l-2 border-emerald-300/40 pl-3">
    <h4 className="font-semibold">Phí qua bot theo ngày bắt đầu giải</h4>
    <p>{guests.length} khách · {ids.size} đăng ký · {present} khách đã đến</p>
    <p>Rake tạm tính {total("rake")} · Phí dịch vụ {total("service")}</p>
    <details>
      <summary className="cursor-pointer py-2">Xem đăng ký và bút toán theo khách</summary>
      <p>Mỗi khách tính một lần trong ngày, kể cả khi vào lại hoặc chơi nhiều giải. Chỉ ghi nhận đến qua đăng ký do bot tạo.</p>
      <ul className="max-h-80 overflow-auto [overflow-wrap:anywhere]">
        {guests.map(g=><li key={g.index} className="py-2">
          <strong>Khách {g.index} · {g.rows.length} đăng ký</strong>
          {g.rows.map(r=><div key={r.id} className="mt-2">
            <p>Mã đăng ký · {r.id}</p>
            <p>{r.entries.some(e=>e.present)?"Đã đến":"Chưa ghi nhận đến"} · Giải {r.tour}</p>
            <p>Rake {vnd(r.fees!.rake)} · Phí dịch vụ {vnd(r.fees!.service)}</p>
            {r.fees!.receipts.map(key=><p key={key}>Mã bút toán · {key}</p>)}
          </div>)}
        </li>)}
      </ul>
    </details>
  </section>;
}

function CompareBookings({fees,daily}:{fees:string[];daily:string[]}) {
  const orders=new Set(daily), billed=new Set(fees);
  const onlyFees=fees.filter(id=>!orders.has(id));
  const onlyDay=daily.filter(id=>!billed.has(id));
  if (!fees.length && !daily.length) return null;
  return <div className="my-2 border-l-2 border-emerald-300/30 pl-3">
    {fees.length>0 && <p>Trùng mã với đơn bot trong ngày · {fees.length-onlyFees.length}/{fees.length}</p>}
    {(onlyFees.length>0 || onlyDay.length>0) && <details>
      <summary className="cursor-pointer py-2">Xem mã khác nhau · {onlyFees.length+onlyDay.length}</summary>
      <p>Phí theo ngày bắt đầu giải. Đơn theo ngày đăng ký. Một mã chỉ xuất hiện ở một bên có thể do khác ngày hoặc trạng thái thanh toán.</p>
      {onlyFees.map(id=><p key={id}>Chỉ có trong nhóm phí · {id}</p>)}
      {onlyDay.map(id=><p key={id}>Chỉ có trong nhóm đơn ngày · {id}</p>)}
    </details>}
  </div>;
}

export default function OperatingSources({data,onDenied,registrations,foodSales,assistedFoodSales}:{
  foodSales?:unknown;assistedFoodSales?:unknown;
  data:OwnerDailyDigestReport;onDenied:()=>void;registrations:SupportDaySource["registrations"];
}) {
  const groups=registrations && dailyTourGroups(registrations.bot,registrations.botTours);
  const [state,setState]=useState<z.infer<typeof evidence>|"loading"|"failed"|null>(null);
  async function load() {
    setState("loading");
    try {
      const {supabase}=await import("@/integrations/supabase/client");
      const response=await supabase.rpc("assistant_owner_operating_sources" as never,{
        p_club_id:data.clubId,p_business_date:data.reportDate,p_revision:data.snapshot!.revision,
      } as never);
      if(response.status===401 || response.status===403 || response.error?.code==="42501") return onDenied();
      if(response.error) throw response.error;
      setState(verify(response.data,data));
    } catch {setState("failed");}
  }
  return <section className="pb-3">
    <button type="button" className="py-3 underline" onClick={load} disabled={state==="loading"}>
      {state==="loading"?"Đang đọc chứng từ…":"Xem đăng ký, chấm công và F&B"}
    </button>
    {state==="failed" && <p>Chưa đối chiếu được chứng từ vận hành của bản này.</p>}
    {state && typeof state==="object" && <div className="space-y-2">
      <p>Gồm mọi kênh đăng ký đã xác nhận cho các giải bắt đầu trong ngày nghiệp vụ. Mỗi khách chỉ tính một lần dù đăng ký lại.</p>
      {state.finance?.length ? <details>
        <summary className="cursor-pointer py-2">Đối chiếu phí với Tài chính &amp; Đối soát</summary>
        <p>Tạm tính theo ngày bắt đầu giải, kể cả đăng ký từ ngày trước. Phí qua bot đã nằm trong tổng phí. Chưa trừ chi phí và chưa tính biên đóng góp.</p>
        <BotFeeDay source={state} />
        <ul className="max-h-80 overflow-auto">{state.finance.map(f=><li key={f.tour} className="border-t border-white/10 py-2">
          <p>Giải · {f.tour}</p>
          <p>{f.buys} lượt sau hoàn · {f.refunds} lượt đã hoàn</p>
          {f.rake!==null && f.service!==null && <p>Mọi kênh · Rake {vnd(f.rake)} · Phí dịch vụ {vnd(f.service)}</p>}
          {f.waiting>0 && <p>{f.waiting} lượt đã thu đang chờ ghế.</p>}
          {f.unavailable>0 && <p>{f.unavailable} lượt thiếu chứng từ phí hợp lệ.</p>}
          {f.originReview>0 && <p>{f.originReview} đăng ký cần kiểm tra xác nhận qua bot.</p>}
          {!f.bot?<p>Chưa đủ căn cứ tách phí qua bot.</p>:f.bot.ids.length?<>
            <p className="font-semibold">Bot tạo {f.bot.ids.length} đăng ký · Rake {vnd(f.bot.rake)} · Phí dịch vụ {vnd(f.bot.service)}</p>
            {f.bot.ids.map(key=><p key={key}>Đăng ký qua bot · {key}</p>)}
          </>:<p>Không có đăng ký do bot tạo trong nhóm đã khớp.</p>}
          {f.bot && groups && <CompareBookings fees={f.bot.ids} daily={groups.get(f.tour)??[]} />}
        </li>)}</ul>
      </details>:null}
      <details>
        <summary className="cursor-pointer py-2">{data.registrations} khách đăng ký · {data.attendance} khách đã đến · {data.entries} lượt</summary>
        {data.rakeAmount===null?<p>Chưa xác minh đủ phí đăng ký.</p>:
          <p>Rake · {vnd(data.rakeAmount)} · Phí dịch vụ · {vnd(data.snapshot!.serviceFee!)}</p>}
        <ol className="max-h-80 overflow-auto">{state.guests.map((group,i)=><li key={group[0].id} className="border-t border-white/10 py-2">
          <strong>Khách {i+1}</strong>
          {group.map(x=><div className="mt-2" key={x.id}>
            <p>Giải · {x.tour}</p><p>Đăng ký · {x.id}</p>
            {x.entries.map(e=><p key={e.id}>{e.present?"Đã đến":"Chưa ghi nhận đến"} · Lượt {e.id}</p>)}
            {x.fees && <><p>Rake · {vnd(x.fees.rake)} · Phí dịch vụ · {vnd(x.fees.service)}</p>
              {x.fees.receipts.map(s=><p key={s}>Bút toán · {s}</p>)}</>}
          </div>)}
        </li>)}</ol>
      </details>
      <details>
        <summary className="cursor-pointer py-2">Hồ sơ có chấm công · {data.staffCount}</summary>
        <p>Tính một lần cho mỗi hồ sơ theo vai trò có ca làm giao với ngày nghiệp vụ.</p>
        <ul className="max-h-64 overflow-auto">{state.staff.map((x,i)=><li key={x.role+x.shifts[0]} className="py-2">
          {x.role==="dealer"?"Dealer":"Nhân viên"} · Hồ sơ {i+1}
          {x.shifts.map(s=><p key={s}>Ca · {s}</p>)}
        </li>)}</ul>
      </details>
      {state.food===null?<p>Chưa có nguồn F&B để đối chiếu.</p>:<details>
        <summary className="cursor-pointer py-2">F&B sau hủy · {vnd(data.fnbAmount!)}</summary>
        <p>Tính khoản thu và khoản hủy theo ngày phát sinh, loại món tặng.</p>
        <FoodOriginCheck ledger={state.food} value={foodSales} assisted={assistedFoodSales} />
        <ul className="max-h-64 overflow-auto">{state.food.map(x=><li key={x.id} className="py-2">
          <p>Đơn · {x.id}</p><p>Thu · {vnd(x.paid)} · Hủy · {vnd(x.cancelled)}</p>
        </li>)}</ul>
      </details>}
    </div>}
  </section>;
}
