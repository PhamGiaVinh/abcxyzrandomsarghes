import { z } from "zod";

const amount = z.number().int().nonnegative().safe();
const uuid = z.string().uuid();
const sales = z.object({
  sales: amount.nullable(),
  reversals: amount.nullable(),
  afterCancellations: z.number().int().safe().optional(),
  priorPeriodReversals: amount.optional(),
  review: z.array(uuid),
  sources: z.array(z.object({
    order: uuid, payment: uuid, cancel: uuid.nullable(), amount, sale: z.boolean(), ticket: uuid.optional(), reply: uuid.optional(),
  })),
}).refine((r) => {
  const orders = [...r.review, ...r.sources.map((s) => s.order)];
  const events = r.sources.flatMap((s) => s.cancel ? [s.payment, s.cancel] : [s.payment]);
  if (new Set(orders).size !== orders.length || new Set(events).size !== events.length ||
    r.sources.some((s) => !s.sale && !s.cancel)) return false;
  if (r.afterCancellations !== undefined || r.priorPeriodReversals !== undefined) {
    if (r.review.length || r.sales === null || r.reversals === null ||
        r.afterCancellations !== r.sales - r.reversals ||
        r.priorPeriodReversals !== r.sources.reduce((n, s) => n + (s.sale ? 0 : s.amount), 0)) return false;
  }
  if (r.review.length) return r.sales === null && r.reversals === null;
  return r.sales === r.sources.reduce((n, s) => n + (s.sale ? s.amount : 0), 0) &&
    r.reversals === r.sources.reduce((n, s) => n + (s.cancel ? s.amount : 0), 0);
});

type Inputs={value:unknown;assisted?:unknown};
type GroupData=z.infer<typeof sales>;
type LedgerEntry={id?:string;paid?:number;cancelled?:number};

function readGroups({value,assisted}:Inputs) {
  const bot=sales.safeParse(value).data;
  const staff=sales.safeParse(assisted).data;
  const ids=(r:GroupData)=>[...r.review,...r.sources.flatMap(s=>[s.order,s.payment,...(s.cancel?[s.cancel]:[])])];
  const automated=new Set(bot?ids(bot):[]);
  const overlap=!!staff && ids(staff).some(id=>automated.has(id));
  const complete=!overlap && bot?.afterCancellations!==undefined && staff?.afterCancellations!==undefined &&
    staff.sources.every(s=>s.ticket && s.reply);
  return {bot,staff,overlap,complete};
}

export function MorningFood({jump,...inputs}:Inputs & {jump:(button:HTMLButtonElement,key:string)=>void}){
  const {bot,staff,complete}=readGroups(inputs);
  if(!complete)return <p className="text-sm text-white/75">F&amp;B sau giảm trừ · Chưa đủ chứng từ theo nguồn tạo đơn</p>;
  return <div className="space-y-1 border-t border-white/10 pt-2 text-sm">
    <p>F&amp;B sau giảm trừ · Theo ngày thu và hủy</p>
    <div className="grid gap-2 sm:grid-cols-2">
      {[bot,staff].map((group,i)=><button type="button" key={i}
        onClick={e=>jump(e.currentTarget,i?"food-staff":"food-bot")}
        className="min-h-11 rounded-lg bg-white/5 px-3 py-2 text-left tabular-nums underline">
        {i?"Nhân viên tạo có AI hỗ trợ":"Đơn bot tạo"} · {group.afterCancellations.toLocaleString("vi-VN")} ₫
      </button>)}
    </div>
    <p className="text-xs text-white/75">Gồm cả đơn tạo trước ngày báo cáo. Số âm có thể do hủy khoản thu kỳ trước.</p>
  </div>;
}

export function FoodOriginCheck({ledger,...inputs}:Inputs & {ledger:LedgerEntry[]}){
  const {bot,staff,complete}=readGroups(inputs);
  const byOrder=new Map(ledger.map(row=>[row.id,row]));
  const rows=complete?[bot,staff].flatMap((group,i)=>group.sources.map(source=>{
    const row=byOrder.get(source.order);
    const problem=!row?"Thiếu mã đơn trong sổ CLB":
      row.paid!==(source.sale?source.amount:0) || row.cancelled!==(source.cancel?source.amount:0)
        ?"Lệch khoản thu hoặc hủy":null;
    return {source,problem,assisted:i===1};
  })):[];
  const issues=rows.filter(row=>row.problem);
  const outside=ledger.length-rows.filter(row=>byOrder.has(row.source.order)).length;
  return <section aria-label="Nguồn đơn F&B" className="my-2 space-y-1 rounded-lg border border-white/15 p-3">
    <h4 className="font-semibold">Đối chiếu với đơn F&amp;B trong CRM</h4>
    {!complete?<p>Chưa đủ chứng từ để tách nguồn đơn F&amp;B.</p>:<>
      {issues.length?<p className="text-amber-200">Cần kiểm tra · {issues.length}/{rows.length} đơn</p>:
        rows.length?<p>Khớp từng khoản thu và hủy · {rows.length}/{rows.length} đơn</p>:
          <p>Không có khoản thu hoặc hủy từ hai nhóm đơn AI.</p>}
      <p>Ngoài hai nhóm · {outside} đơn</p>
      <p className="text-xs text-white/75">Đơn đã khớp nằm trong sổ CLB. Không cộng thêm vào doanh thu. Hủy đơn chưa xác nhận hoàn tiền.</p>
      {rows.length>0 && <details>
        <summary className="cursor-pointer py-2">Xem mã đơn và chứng từ theo nguồn</summary>
        <ul className="max-h-72 divide-y divide-white/10 overflow-auto">
          {[...issues,...rows.filter(row=>!row.problem)].map(({source:s,problem,assisted})=>{
            const row=byOrder.get(s.order);
            return <li key={s.order} className="break-all py-2">
              <p>{assisted?"Nhân viên tạo có AI hỗ trợ":"Bot tạo"} · {s.order}</p>
              {problem && <p className="text-amber-200">{problem}</p>}
              <p>CRM · Thu {(s.sale?s.amount:0).toLocaleString("vi-VN")} ₫ · Hủy {(s.cancel?s.amount:0).toLocaleString("vi-VN")} ₫</p>
              {row && problem && <p>Sổ CLB · Thu {row.paid.toLocaleString("vi-VN")} ₫ · Hủy {row.cancelled.toLocaleString("vi-VN")} ₫</p>}
              <p>{s.sale?"Thu trong kỳ":"Thu kỳ trước"} · {s.payment}</p>
              {s.cancel && <p>Hủy · {s.cancel}</p>}
              {assisted && <p>Phiếu · {s.ticket} · Phản hồi · {s.reply}</p>}
            </li>;
          })}
        </ul>
      </details>}
    </>}
  </section>;
}

export default function FoodSales(inputs:Inputs) {
  const {bot,staff,overlap}=readGroups(inputs);
  if(overlap)return <p>Cần đối soát F&B vì có chứng từ trùng giữa hai nguồn.</p>;
  return <>
    {bot ? <Group r={bot} /> : <p>Chưa đối soát được doanh thu F&B do bot tạo.</p>}
    {staff && staff.sources.every(s => s.ticket && s.reply)
      ? <Group r={staff} assisted />
      : <p>Chưa đối soát được doanh thu F&B có AI hỗ trợ.</p>}
  </>;
}

function Group({ r, assisted }: { r: z.infer<typeof sales>; assisted?: boolean }) {
  return <section tabIndex={-1} data-morning={assisted?"food-staff":"food-bot"} className="space-y-2 border-t border-white/10 py-3 text-sm">
    <h4 className="font-semibold">{assisted ? "Doanh thu F&B từ đơn nhân viên tạo có AI hỗ trợ" : "Doanh thu F&B từ đơn bot tạo"}</h4>
    {assisted && <p>Chỉ gồm đơn khách xác nhận gắn với phiếu chuyển từ AI cho nhân viên. Khoản thu này chưa chứng minh AI làm tăng doanh thu.</p>}
    <p>Tính theo ngày thu và ngày hủy, gồm cả đơn tạo trước đó. Loại đơn tặng.</p>
    {r.sales === null || r.reversals === null ? (
      <details>
        <summary>Chưa công bố tổng · {r.review.length} đơn cần đối soát</summary>
        {r.review.map((id) => <p key={id} className="break-all">{id}</p>)}
      </details>
    ) : <>
      <p>Đã thu · {r.sales.toLocaleString("vi-VN")} ₫</p>
      <p>Giảm trừ do hủy · {r.reversals.toLocaleString("vi-VN")} ₫</p>
      {r.priorPeriodReversals !== undefined && r.reversals > 0 &&
        <p className="pl-3 text-emerald-100/80">Trong đó, đơn thu kỳ trước · {r.priorPeriodReversals.toLocaleString("vi-VN")} ₫</p>}
      {r.afterCancellations !== undefined && <>
        <p className="font-semibold tabular-nums">Sau giảm trừ · {r.afterCancellations.toLocaleString("vi-VN")} ₫</p>
        {r.afterCancellations < 0 && <p className="text-amber-200">Hủy đơn thu từ kỳ trước có thể làm số sau giảm trừ âm.</p>}
      </>}
    </>}
    <p>Giảm trừ theo sổ F&B. Việc hoàn tiền cho khách cần chứng từ riêng.</p>
    {r.sources.length > 0 && <details>
      <summary>Đơn đã đối soát · {r.sources.length}</summary>
      <ul className="max-h-64 overflow-auto break-all">
        {r.sources.map((s) => <li key={s.order} className="py-2">
          <p>Đơn {s.order} · <span className="whitespace-nowrap tabular-nums">{s.amount.toLocaleString("vi-VN")} ₫</span></p>
          <p>{s.sale ? "Thu trong kỳ" : "Thu kỳ trước"} · {s.payment}</p>
          {assisted && <><p>Phiếu hỗ trợ · {s.ticket}</p><p>Phản hồi nhân viên · {s.reply}</p></>}
          {s.cancel && <p>Hủy trong kỳ · {s.cancel}</p>}
        </li>)}
      </ul>
    </details>}
  </section>;
}
