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

const foodCosts=z.object({
  artifact:uuid,net:z.number().int().safe().nullable(),compNet:z.number().int().safe().nullable(),
  rows:z.array(z.object({
    id:uuid,comp:z.boolean(),sale:z.boolean(),cancel:z.boolean(),
    cost:amount.nullable(),returned:amount.nullable(),lines:z.array(uuid),
  }).strict()),
}).strict();

const signed=z.number().int().safe();
const marginGroup=z.object({ids:z.array(uuid),revenue:signed,cost:signed,difference:signed}).strict();
const margins=z.object({artifact:uuid,bot:marginGroup,assisted:marginGroup}).strict();

function FoodMargins({raw,costs,groups}:{
  raw:unknown; costs:z.infer<typeof foodCosts>; groups?:GroupData[];
}){
  const summary=margins.safeParse(raw).data;
  const entries=new Map(costs.rows.map(x=>[x.id,x]));
  const matches=(group:GroupData,part:z.infer<typeof marginGroup>)=>{
    const ids=new Set(part.ids);
    if(ids.size!==part.ids.length || ids.size!==group.sources.length || group.afterCancellations!==part.revenue ||
      BigInt(part.revenue)-BigInt(part.cost)!==BigInt(part.difference))return false;
    let total=BigInt(0);
    for(const source of group.sources){
      const row=entries.get(source.order);
      if(!ids.has(source.order) || !row || row.comp || row.sale!==source.sale || row.cancel!==!!source.cancel ||
        row.cost===null || row.returned===null)return false;
      total+=BigInt(row.sale?row.cost:0)-BigInt(row.returned);
    }
    return total===BigInt(part.cost);
  };
  const verified=summary && summary.artifact===costs.artifact && groups &&
    matches(groups[0],summary.bot) && matches(groups[1],summary.assisted);
  const vnd=(n:number)=>n.toLocaleString("vi-VN")+"\u00a0₫";
  return <section aria-label="Chênh lệch F&B theo nguồn" className="space-y-2 border-t border-white/10 py-2 [text-wrap:pretty]">
    <h5 className="font-semibold">Chênh lệch F&amp;B theo nguồn</h5>
    {!verified?<p>Chưa đủ căn cứ đối chiếu chênh lệch theo nguồn.</p>:<>
      {[summary.bot,summary.assisted].map((part,i)=><div key={i}>
        <p className="font-semibold">{i?"Nhân viên tạo có AI hỗ trợ":"Bot tạo"} · {part.ids.length} đơn · Chênh lệch {vnd(part.difference)}</p>
        <p>Thu sau hủy {vnd(part.revenue)} · Giá vốn sau hoàn {vnd(part.cost)}</p>
      </div>)}
      <p className="text-xs text-white/75">Thu sau hủy trừ giá vốn sau hoàn của cùng nhóm đơn. Chưa trừ chi phí AI và vận hành. Món tặng được theo dõi riêng.</p>
    </>}
  </section>;
}

const foodSupport=z.object({
  artifact:uuid,net:signed,belowNet:signed,
  rows:z.array(z.object({id:uuid,price:amount,net:signed,kind:z.enum(["comp","below"])}).strict()),
}).strict();

function FoodSupport({raw,costs,sales}:{raw:unknown;costs:z.infer<typeof foodCosts>;sales:Map<string|undefined,LedgerEntry>}){
  if(raw===undefined)return null;
  const summary=foodSupport.safeParse(raw).data;
  const orders=new Map(summary?.rows.map(x=>[x.id,x]));
  const receipts=new Map(costs.rows.map(x=>[x.id,x]));
  const verified=summary && summary.artifact===costs.artifact && orders.size===summary.rows.length &&
    costs.rows.every(x=>{
      const line=sales.get(x.id), item=orders.get(x.id);
      if(!x.comp && x.sale && x.cancel && line?.paid!==line?.cancelled)return false;
      const price=x.comp?0:x.sale?line?.paid:line?.cancelled;
      if(price===undefined || x.cost===null || x.returned===null)return false;
      if(!x.comp && price>=x.cost)return !item;
      return item && item.kind===(x.comp?"comp":"below") && item.price===price &&
        item.net===(x.sale?x.cost:0)-x.returned;
    }) && summary.rows.every(x=>receipts.has(x.id)) &&
    summary.rows.reduce((n,x)=>n+BigInt(x.net),BigInt(0))===BigInt(summary.net) &&
    BigInt(summary.net)-BigInt(summary.belowNet)===BigInt(costs.compNet!);
  if(!verified)return <p>Chưa khớp chi phí món tặng và đơn bán dưới giá vốn.</p>;
  const money=(value:number)=>value.toLocaleString("vi-VN")+" ₫";
  const gifts=summary.rows.filter(row=>row.kind==="comp").length;
  return <section aria-label="Món tặng và đơn bán dưới giá vốn" className="space-y-1 border-t border-white/10 py-2">
    <p className="font-semibold">Giá vốn món tặng và đơn bán dưới giá vốn · {money(summary.net)}</p>
    <p>Đơn bán dưới giá vốn · {money(summary.belowNet)}</p>
    <p>Đơn tặng {gifts} · Đơn bán dưới giá vốn {summary.rows.length-gifts}</p>
    <p className="text-xs text-white/75">Mỗi đơn chỉ tính một lần trong ngày, kể cả khi vừa thu vừa hủy.</p>
    <p>Chỉ tính ở cấp ngày, không phân bổ vào giải. Các khoản này đã nằm trong giá vốn toàn CLB.</p>
    {summary.rows.length>0 && <details>
      <summary className="cursor-pointer py-2">Xem {summary.rows.length} đơn và giá bán ban đầu</summary>
      <ul className="max-h-80 divide-y divide-white/10 overflow-auto [overflow-wrap:anywhere]">
        {summary.rows.map(x=>{
          const receipt=receipts.get(x.id)!;
          const activity=receipt.comp
            ? !receipt.sale?"Hủy đơn tặng kỳ trước":receipt.cancel?"Tặng và hủy trong ngày":"Tặng trong ngày"
            : !receipt.sale?"Hủy đơn thu kỳ trước":receipt.cancel?"Thu và hủy trong ngày":"Thu trong ngày";
          return <li key={x.id} className="space-y-1 py-2">
          <p>{x.kind==="comp"?"Tặng":"Bán dưới giá vốn"} · {x.id}</p>
          <p>{activity}</p>
          <p>Giá bán {money(x.price)} · Giá vốn trong ngày {money(x.net)}</p>
          <p>Giá vốn ban đầu {money(receipt.cost!)} · Hoàn trong ngày {money(receipt.returned!)}</p>
          {receipt.lines.map(line=><p className="text-xs text-white/75" key={line}>Dòng hàng · {line}</p>)}
        </li>;
        })}
      </ul>
    </details>}
  </section>;
}

function FoodCosts({raw,artifact,ledger,origins,groups,margins,support}:{
  support?:unknown;
  groups?:GroupData[];margins:unknown;
  raw:unknown;artifact:string;ledger:LedgerEntry[];origins:Map<string,string>;
}){
  const costs=foodCosts.safeParse(raw).data;
  const sales=new Map(ledger.map(row=>[row.id,row]));
  const ids=costs?.rows.flatMap(x=>x.lines)??[];
  const invalid=costs?.rows.filter(x=>{
    const row=sales.get(x.id);
    return x.cost===null || x.returned===null || x.returned>x.cost || !x.lines.length ||
      (!x.sale && !x.cancel) || (!x.cancel && x.returned!==0) ||
      (x.comp ? !!row : !row || (!x.sale && row.paid!==0) || (!x.cancel && row.cancelled!==0));
  });
  const matches=(comp:boolean,total:number|null)=>total!==null && costs?.rows.filter(x=>x.comp===comp)
    .reduce((n,x)=>n+BigInt(x.sale?x.cost!:0)-BigInt(x.returned!),BigInt(0))===BigInt(total);
  const ok=costs && costs.artifact===artifact && !invalid?.length &&
    new Set(ids).size===ids.length && new Set(costs.rows.map(x=>x.id)).size===costs.rows.length &&
    costs.rows.filter(x=>!x.comp).length===ledger.length && matches(false,costs.net) && matches(true,costs.compNet);
  const money=(value:number)=>value.toLocaleString("vi-VN")+" ₫";
  return <section aria-label="Giá vốn F&B" className="my-3 space-y-1">
    <h4 className="font-semibold">Giá vốn F&amp;B toàn CLB</h4>
    {!ok?<div className="text-amber-200">
      <p>Chưa đủ chứng từ giá vốn của bản này.</p>
      {costs?.artifact===artifact && invalid?.map(x=><p key={x.id} className="break-all">Cần kiểm tra đơn · {x.id}</p>)}
    </div>:<>
      <p>Giá vốn đơn bán sau hoàn · {money(costs.net!)}</p>
      <p>Giá vốn món tặng sau hoàn · {money(costs.compNet!)}</p>
      <p>Ghi nhận khi thu, trừ giá vốn được hoàn khi hủy. Có thể gồm đơn kỳ trước.</p>
      <FoodSupport raw={support} costs={costs} sales={sales} />
      <FoodMargins costs={costs} raw={margins} groups={groups} />
      {costs.rows.length>0 && <details>
        <summary className="cursor-pointer py-2">Xem giá vốn theo {costs.rows.length} đơn</summary>
        <ul className="max-h-80 divide-y divide-white/10 overflow-auto [overflow-wrap:anywhere]">
          {costs.rows.map(x=><li key={x.id} className="py-2">
            <p>{x.comp?"Món tặng":origins.get(x.id)??"Đơn bán"} · {x.id}</p>
            <p>Ghi nhận {money(x.sale?x.cost!:0)} · Hoàn giá vốn {money(x.returned!)}</p>
            {x.lines.map(id=><p key={id}>Dòng hàng · {id}</p>)}
          </li>)}
        </ul>
      </details>}
    </>}
  </section>;
}

export function FoodOriginCheck({ledger,costs,margins,artifact,support,...inputs}:Inputs & {support?:unknown;margins:unknown;ledger:LedgerEntry[];costs:unknown;artifact:string}){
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
    <FoodCosts raw={costs} support={support} margins={margins} groups={complete&&!issues.length?[bot,staff]:undefined}
      artifact={artifact} ledger={ledger} origins={new Map(rows.filter(x=>!x.problem).map(x=>
      [x.source.order,x.assisted?"Nhân viên tạo có AI hỗ trợ":"Đơn bot tạo"]))} />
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
