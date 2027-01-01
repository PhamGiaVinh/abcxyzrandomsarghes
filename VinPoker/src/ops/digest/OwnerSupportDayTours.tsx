import { useRef, useState } from "react";
import { dailyTourGroups } from "./OwnerSupportDayOrders";
import { z } from "zod";
import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABELS, type ExpenseCategory } from "@/lib/clubExpenses/types";
import { loadFinalTourRevenue, TourRevenueAccessDenied, type FinalTourRevenue } from "../finance/tourRevenueRead";

function ClubTime({ at, zone }: { at: string; zone: string }) {
  return <time dateTime={at} title={at} className="tabular-nums whitespace-nowrap">
    {new Date(at).toLocaleString("vi-VN", {
      timeZone: zone, day: "2-digit", month: "2-digit", year: "numeric",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    })}
  </time>;
}

function TourFees({ tour, onDenied, zone }: { tour: string; onDenied: () => void; zone: string }) {
  const [result, setResult] = useState<FinalTourRevenue | "loading" | "failed" | null>(null);
  async function read() {
    setResult("loading");
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const final = await loadFinalTourRevenue(supabase, tour);
      const s = final.snapshot;
      if (s && (s.uniquePlayers > s.paidBuys || s.waitingSeatBuys > s.paidBuys ||
        s.rake === null || s.serviceFee === null || s.platformFee === null || s.collected === null ||
        s.rake + s.serviceFee + s.platformFee > s.collected)) {
        throw Error("Inconsistent final tour receipts");
      }
      setResult(final);
    } catch (error) {
      if (error instanceof TourRevenueAccessDenied) return onDenied();
      setResult("failed");
    }
  }
  const report = typeof result === "object" ? result : null;
  const row = report?.snapshot;
  return <>
    <button type="button" className="py-3 underline" disabled={result === "loading"} onClick={read}>
      {result === "loading" ? "Đang tra cứu…" : "Xem phí khi đóng đăng ký"}
    </button>
    {result === "failed" && <p>Không đọc được bản chốt. Kiểm tra quyền tài chính hoặc thử lại.</p>}
    {report && !row && <p>{report.status === "buy_open" ? "Giải còn mở đăng ký." :
      report.status === "closure_changed" ? "Mốc đóng đăng ký đã thay đổi." : "Chưa có bản chốt hợp lệ."}</p>}
    {row && <div className="space-y-1 border-l-2 border-emerald-300/30 pl-3">
      <p>{row.name} · Ngày giải {row.eventDay}</p>
      <p className="font-semibold">{row.uniquePlayers.toLocaleString("vi-VN")} người chơi · {row.paidBuys.toLocaleString("vi-VN")} lượt đã thu</p>
      {row.waitingSeatBuys > 0 && <p>Trong đó, {row.waitingSeatBuys.toLocaleString("vi-VN")} lượt chờ ghế</p>}
      {row.refundedBuys > 0 && <p>Đã loại {row.refundedBuys.toLocaleString("vi-VN")} lượt hoàn tiền</p>}
      <p>Rake toàn giải · {row.rake?.toLocaleString("vi-VN")} ₫</p>
      <p>Phí dịch vụ toàn giải · {row.serviceFee?.toLocaleString("vi-VN")} ₫</p>
      {row.registrationClosedAt && <p>Đóng đăng ký lúc <ClubTime at={row.registrationClosedAt} zone={zone} /> ({zone})</p>}
      {report?.capturedAt && <p>Ghi nhận lúc <ClubTime at={report.capturedAt} zone={zone} /> ({zone})</p>}
    </div>}
  </>;
}

const money = z.number().int().nonnegative().safe().nullable();
const fees = z.object({
  tour: z.string().uuid(), revision: z.number().int(), asOf: z.string().datetime({ offset: true }),
  rake: money, serviceFee: money,
  orders: z.array(z.object({
    id: z.string().uuid(), state: z.enum(["verified", "review", "refunded"]),
    movements: z.array(z.string().uuid()),
    confirmation: z.object({
      at: z.string().datetime({ offset:true }), kind: z.enum(["initial","reentry"]),
    }).nullable().optional(),
    rake: money.optional(), serviceFee: money.optional(),
  })),
});
const states = { verified: "Đã đối soát", review: "Cần kiểm tra", refunded: "Đã hoàn tiền" };
type Scope = { onDenied: () => void; club: string; day: string; revision: number;
  reentries: string[]; start: string; endExclusive: string; zone: string };

const units = money.unwrap();
const funding = z.object({
  state:z.literal("verified"), capturedAt:z.string().datetime({offset:true}),
  paidBuys:units.positive(), refundedBuys:units, uniquePlayers:units, waitingSeatBuys:units,
  playerFunded:units, collected:units, rake:units, serviceFee:units, platformFee:units,
  guarantee:money, subsidy:money, feeRevenue:units, botFee:units, botCount:units,
  afterSubsidy:z.number().int().safe().nullable(),
  receipts:z.array(z.object({
    id:z.string().uuid(), refunded:z.boolean(), movements:z.array(z.string().uuid()).min(1), fee:units,
    confirmation:z.object({kind:z.enum(["initial","reentry"]),at:z.string().datetime({offset:true})}).nullable(),
  })),
});
function TourFunding({club, day, revision, tour, zone, onDenied}:Scope & {tour:string}) {
  const [result,setResult]=useState<(z.infer<typeof funding> & {asOf:string})|"loading"|"review"|"event"|null>(null);
  async function read(){
    setResult("loading");
    try {
      const {supabase}=await import("@/integrations/supabase/client");
      const {data,error,status}=await supabase.rpc("assistant_tour_funding" as never,{
        p_club:club,p_day:day,p_revision:revision,p_tour:tour,
      } as never);
      if(status===401 || status===403 || error?.code==="42501")return onDenied();
      if(error) throw error;
      const scope=z.object({club:z.literal(club),day:z.literal(day),revision:z.literal(revision),
        tour:z.literal(tour),asOf:z.string().datetime({offset:true}),state:z.string()}).parse(data);
      if(scope.state==="event")return setResult("event");
      const r=funding.parse(data);
      const movements=r.receipts.flatMap(x=>x.movements);
      const attributed=r.receipts.filter(x=>x.confirmation);
      if(r.receipts.some(x=>x.refunded && (x.fee!==0 || x.confirmation!==null || x.movements.length<2)) ||
        attributed.some(x=>Date.parse(x.confirmation!.at)>Date.parse(r.capturedAt)) ||
        attributed.length!==r.botCount || attributed.reduce((sum,x)=>sum+x.fee,0)!==r.botFee ||
        r.receipts.reduce((sum,x)=>sum+x.fee,0)!==r.feeRevenue || r.feeRevenue!==r.rake+r.serviceFee ||
        r.afterSubsidy!==(r.subsidy===null?null:r.feeRevenue-r.subsidy) ||
        new Set(movements).size!==movements.length || new Set(r.receipts.map(x=>x.id)).size!==r.receipts.length ||
        r.receipts.length!==r.paidBuys+r.refundedBuys || r.receipts.filter(x=>x.refunded).length!==r.refundedBuys ||
        r.uniquePlayers>r.paidBuys || r.waitingSeatBuys>r.paidBuys || Date.parse(r.capturedAt)>Date.parse(scope.asOf) ||
        r.playerFunded+r.rake+r.serviceFee+r.platformFee!==r.collected ||
        r.subsidy!==(r.guarantee===null?null:Math.max(0,r.guarantee-r.playerFunded))) throw Error("Funding mismatch");
      setResult({...r,asOf:scope.asOf});
    } catch { setResult("review"); }
  }
  const row=typeof result==="object"?result:null;
  return <section aria-label="Quỹ thưởng toàn giải" className="space-y-1">
    <button type="button" className="py-3 underline" disabled={result==="loading"} onClick={read}>
      {result==="loading"?"Đang đối chiếu…":"Đối chiếu quỹ thưởng toàn giải"}
    </button>
    {result==="event" && <p>Bù quỹ tính ở cấp sự kiện. Xem nguồn vận hành của ngày chốt sự kiện.</p>}
    {result==="review" && <p>Chưa đủ chứng từ đối chiếu quỹ. Kiểm tra bản chốt và giao dịch Cashier.</p>}
    {row && <div className="space-y-1 border-l-2 border-emerald-300/30 pl-3">
      <p>Toàn giải · Mọi kênh · Chốt lúc <ClubTime at={row.capturedAt} zone={zone} /></p>
      <p>{row.uniquePlayers} người chơi · {row.paidBuys} lượt đã thu · Đã loại {row.refundedBuys} lượt hoàn</p>
      <p>Người chơi góp vào quỹ · {row.playerFunded.toLocaleString("vi-VN")} ₫</p>
      {row.guarantee===null?<p>Thiếu mức bảo đảm, chưa tính bù quỹ.</p>:<>
        <p>Bảo đảm hiện tại · {row.guarantee.toLocaleString("vi-VN")} ₫</p>
        <p className="font-semibold">Bù quỹ tạm tính · {row.subsidy?.toLocaleString("vi-VN")} ₫</p>
      </>}
      <p>Tra cứu lúc <ClubTime at={row.asOf} zone={zone} /> ({zone})</p>
      <p>Rake · {row.rake.toLocaleString("vi-VN")} ₫</p>
      <p>Phí dịch vụ · {row.serviceFee.toLocaleString("vi-VN")} ₫</p>
      <p>Phí nền tảng · {row.platformFee.toLocaleString("vi-VN")} ₫</p>
      <p className="font-semibold">Doanh thu phí toàn giải · {row.feeRevenue.toLocaleString("vi-VN")} ₫</p>
      <p>Trong đó qua bot · {row.botCount} lượt · {row.botFee.toLocaleString("vi-VN")} ₫</p>
      <p>Gồm rake và phí dịch vụ. Không cộng phí nền tảng hoặc cộng lại phần qua bot.</p>
      {row.afterSubsidy!==null && <p className="font-semibold">Phí sau bù quỹ · {row.afterSubsidy.toLocaleString("vi-VN")} ₫</p>}
      <p>Tạm tính, chưa tính thu khác, lương và chi phí trực tiếp của giải.</p>
      <details className="break-all"><summary className="py-2 cursor-pointer">Chứng từ Cashier ({row.receipts.length} đăng ký)</summary>
        {row.receipts.map(r=><div key={r.id} className="mb-2">
          <p>{r.refunded?"Đã hoàn":"Đã thu"} · {r.id}</p>
          {!r.refunded && <p className="break-normal">
            {r.confirmation?<>{r.confirmation.kind==="initial"?"Đăng ký qua bot":"Re-entry qua bot"} · <ClubTime at={r.confirmation.at} zone={zone} /></>:"Chưa quy cho bot"}
            {" · Phí "}{r.fee.toLocaleString("vi-VN")} ₫
          </p>}
          {r.movements.map(m=><p key={m}>{m}</p>)}
        </div>)}
      </details>
    </div>}
  </section>;
}

function BotFees({ onDenied, club, day, revision, tour, ids, reentries, start, endExclusive, zone }: Scope & { tour: string; ids: string[] }) {
  const [filter, setFilter] = useState("all");
  const [result, setResult] = useState<z.infer<typeof fees> | "loading" | "failed" | null>(null);
  async function read() {
    setResult("loading");
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const { data, error, status } = await supabase.rpc("assistant_bot_fees" as never, {
        p_club: club, p_day: day, p_revision: revision, p_tour: tour,
      } as never);
      if (status === 401 || status === 403 || error?.code === "42501") return onDenied();
      if (error) throw error;
      const row = fees.parse(data);
      const expected = new Set(ids);
      const movements = row.orders.flatMap(o => o.movements);
      const detailed = row.orders.some(o => o.rake !== undefined || o.serviceFee !== undefined);
      const hasFees = row.orders.some(o => o.state === "verified");
      const withConfirmations = row.orders.some(o => o.confirmation !== undefined);
      const repeat = new Set(reentries);
      if (row.tour !== tour || row.revision !== revision ||
          row.orders.some(o => !expected.delete(o.id) ||
            (withConfirmations && (o.confirmation === undefined || (!o.confirmation && o.state === "verified"))) ||
            (o.confirmation && (repeat.has(o.id) !== (o.confirmation.kind === "reentry") ||
              Date.parse(o.confirmation.at) < Date.parse(start) ||
              Date.parse(o.confirmation.at) >= Date.parse(endExclusive) ||
              Date.parse(o.confirmation.at) > Date.parse(row.asOf))) ||
            (detailed && (o.state === "verified"
              ? o.rake == null || o.serviceFee == null
              : o.rake !== null || o.serviceFee !== null)) ||
            (o.state === "verified" && !o.movements.length) ||
            (o.state === "refunded" && o.movements.length < 2)) ||
          expected.size || new Set(movements).size !== movements.length ||
          (row.rake !== null) !== hasFees || (row.serviceFee !== null) !== hasFees) {
        throw Error("Invalid fee evidence");
      }
      // Validate the server totals only. Never substitute a client estimate.
      if (detailed && hasFees) {
        for (const key of ["rake", "serviceFee"] as const) {
          const sum = row.orders.reduce((n, order) => n + (order[key] ?? 0), 0);
          if (sum !== row[key]) throw Error("Inconsistent fee evidence");
        }
      }
      setFilter("all");
      setResult(row);
    } catch {
      setResult("failed");
    }
  }
  return <section>
    <button type="button" className="py-3 underline" disabled={result === "loading"} onClick={read}>
      {result === "loading" ? "Đang đối soát…" : "Đối soát phí đăng ký qua bot"}
    </button>
    {result === "failed" && <p>Chưa xác minh được phí qua bot. Vui lòng thử lại.</p>}
    {result && typeof result === "object" && <>
      <p>Đối soát lúc <ClubTime at={result.asOf} zone={zone} /> ({zone}) · Chỉ tính lượt đã đối soát trong nhóm đăng ký ngày {day}.</p>
      {result.orders.every(o => o.confirmation === undefined) &&
        <p>Bản đối soát cũ thiếu thời điểm xác nhận báo giá.</p>}
      {result.rake === null ? <p>Chưa có lượt đủ điều kiện tính phí.</p> :
        <p>Rake qua bot · {result.rake.toLocaleString("vi-VN")} ₫ · Phí dịch vụ · {result.serviceFee?.toLocaleString("vi-VN")} ₫</p>}
      <div className="my-2 space-y-1">
        <p>{Object.entries(states).map(([state, label]) =>
          label + " " + result.orders.filter(o => o.state === state).length
        ).join(" · ")}</p>
        <label className="block">
          <span className="block">Lọc chứng từ theo trạng thái</span>
          <select className="min-h-11 w-full rounded-lg border border-white/20 bg-[#07100c] px-2"
            aria-label="Lọc chứng từ theo trạng thái" value={filter}
            onChange={event => setFilter(event.target.value)}>
            <option value="all">Tất cả ({result.orders.length})</option>
            {Object.entries(states).map(([state, label]) =>
              <option key={state} value={state} disabled={!result.orders.some(o => o.state === state)}>{label}</option>)}
          </select>
        </label>
        {filter !== "all" && <p className="text-sm">Bộ lọc chỉ thay đổi danh sách chứng từ. Tổng phí vẫn tính trên tất cả lượt đã đối soát.</p>}
      </div>
      {result.orders.filter(o => filter === "all" || o.state === filter).map(o => <div key={o.id} className="break-all py-1">
        <p>{states[o.state]} · {o.id}</p>
        {o.confirmation ? <p>{o.confirmation.kind === "initial" ? "Đăng ký mới" : "Đăng ký lại"} · Xác nhận báo giá lúc <ClubTime at={o.confirmation.at} zone={zone} /></p>
          : o.confirmation === null && <p>Chưa khớp xác nhận báo giá.</p>}
        {o.rake != null && o.serviceFee != null &&
          <p>Rake từng lượt · {o.rake.toLocaleString("vi-VN")} ₫ · Phí dịch vụ · {o.serviceFee.toLocaleString("vi-VN")} ₫</p>}
        {o.movements.map(id => <p key={id}>Chứng từ · {id}</p>)}
      </div>)}
    </>}
  </section>;
}
const signed = z.number().int().safe();
const category = z.enum(EXPENSE_CATEGORIES as [ExpenseCategory,...ExpenseCategory[]]);
const periodLabels={
  draft:"Bản nháp",rejected:"Đã từ chối",submitted:"Đã trình",approved:"Đã duyệt",
  locked:"Đã khóa",payment_prepared:"Đã lập chứng từ",paid:"Đã trả",reconciled:"Đã đối soát",
};
const expenses = z.object({
  categories:z.record(category,z.object({paid:signed,unpaid:signed,count:signed.positive()}).strict()).optional(),
  club:z.string(), day:z.string().date(), revision:z.number().int(), tour:z.string().uuid(),
  asOf:z.string().datetime({offset:true}), paid:signed.nullable(), unpaid:signed.nullable(),
  ptPaid:signed.positive().nullable(),
  ptMonths:z.array(z.object({
    id:z.string().uuid(),from:z.string().date(),to:z.string().date(),
    status:z.enum(["draft","rejected","submitted","approved","locked","payment_prepared","paid","reconciled"]).nullable(),
    receipts:z.array(z.string().uuid()).min(1),
  }).strict()).optional(),
  ptOverlaps:z.array(z.tuple([z.string().uuid(),z.string().uuid()])).optional(),
  ptReceipts:z.array(z.object({
    id:z.string().uuid(), sessions:z.array(z.string().uuid()).min(1).refine(ids=>new Set(ids).size===ids.length), at:z.string().datetime({offset:true}), amount:signed.positive(),
  }).strict()),
  rows:z.array(z.object({
    id:z.string().uuid(), category,
    at:z.string().datetime({offset:true}), paid:z.boolean(), amount:signed.refine(n=>n!==0),
    adjusts:z.string().uuid().optional(),
  }).strict()),
}).strict();

type ExpenseRows = z.infer<typeof expenses>["rows"];

// A parent may legitimately fall outside this business day. Keep the signed
// journal intact but do not use an incomplete chain to suggest a payroll match.
function correctionIssues(rows: ExpenseRows) {
  const byId=new Map(rows.map(row=>[row.id,row]));
  const checked=new Map<string,string>();
  for (const row of rows) {
    if (!row.paid || !row.adjusts || checked.has(row.id)) continue;
    const path=new Set<string>();
    let current=row, reason="";
    while (current.adjusts) {
      if (checked.has(current.id)) { reason=checked.get(current.id)!; break; }
      if (path.has(current.id)) { reason="Chuỗi điều chỉnh khép vòng"; break; }
      path.add(current.id);
      const parent=byId.get(current.adjusts);
      if (!parent) { reason="Không thấy chứng từ được điều chỉnh trong ngày"; break; }
      if (!parent.paid) {
        reason="Chứng từ được điều chỉnh chưa trả · "+parent.id;
        if (parent.adjusts) reason+=" · Điều chỉnh cho "+parent.adjusts;
        break;
      }
      if (current.category!==parent.category) { reason="Loại chi thay đổi trong chuỗi điều chỉnh · "+current.id; break; }
      current=parent;
    }
    for (const id of path) checked.set(id,reason);
  }
  return checked;
}

const priorExpense=z.object({
  club:z.string(),day:z.string().date(),revision:z.number().int(),tour:z.string().uuid(),
  adjusts:z.string().uuid().nullable(),correction:z.string().uuid(),id:z.string().uuid(),category,paid:z.boolean(),
  at:z.string().datetime({offset:true}),amount:signed.refine(n=>n!==0),
}).strict();

const expenseFamily=expenses.pick({club:true,day:true,revision:true,tour:true,asOf:true,rows:true}).extend({
  root:z.string().uuid(),correction:z.string().uuid(),
  paid:z.string().regex(/^(0|-?[1-9]\d*)$/),unpaid:z.string().regex(/^(0|-?[1-9]\d*)$/),
}).strict();

function ExpenseFamily({journal,row,prior,start,endExclusive,zone,onDenied}:ExpenseReviewProps & {
  row:ExpenseRows[number];prior:z.infer<typeof priorExpense>[];
}){
  const [value,setValue]=useState<z.infer<typeof expenseFamily>|"loading"|"failed"|null>(null);
  async function read(){
    setValue("loading");
    try{
      const {supabase}=await import("@/integrations/supabase/client");
      const {data,error,status}=await supabase.rpc("assistant_tour_expense_family" as never,{
        p_club:journal.club,p_day:journal.day,p_revision:journal.revision,p_tour:journal.tour,p_correction:row.id,
      } as never);
      if(status===401 || status===403 || error?.code==="42501")return onDenied();
      if(error)throw error;
      const r=expenseFamily.parse(data);
      const byId=new Map(r.rows.map(x=>[x.id,x]));
      const today=new Map(journal.rows.map(x=>[x.id,x]));
      const matches=(a:ExpenseRows[number],b:ExpenseRows[number]|undefined)=>b &&
        a.category===b.category && a.adjusts===b.adjusts && a.amount===b.amount && a.paid===b.paid &&
        Date.parse(a.at)===Date.parse(b.at);
      if(r.club!==journal.club || r.tour!==journal.tour || r.day!==journal.day || r.revision!==journal.revision ||
        r.correction!==row.id || r.root!==prior[prior.length-1].id || Date.parse(r.asOf)<Date.parse(journal.asOf) ||
        byId.size!==r.rows.length || !matches(row,byId.get(row.id)) ||
        prior.some(p=>!matches({...p,adjusts:p.adjusts??undefined},byId.get(p.id))))throw Error("source");
      const reached=new Set<string>();
      let paid=0n,unpaid=0n;
      // Server returns ancestors before descendants. Shared ancestors appear only once.
      for(const x of r.rows){
        if(x.category!==row.category || Date.parse(x.at)>=Date.parse(endExclusive) ||
          (Date.parse(x.at)>=Date.parse(start) ? !matches(x,today.get(x.id)) : today.has(x.id)) ||
          (x.adjusts ? !reached.has(x.adjusts) || (x.paid && !byId.get(x.adjusts)?.paid) : x.id!==r.root))
          throw Error("receipt");
        reached.add(x.id);
        if(x.paid)paid+=BigInt(x.amount);else unpaid+=BigInt(x.amount);
      }
      if(journal.rows.some(x=>x.adjusts && reached.has(x.adjusts) && !reached.has(x.id)) ||
        paid.toString()!==r.paid || unpaid.toString()!==r.unpaid)throw Error("incomplete");
      setValue(r);
    }catch{setValue("failed");}
  }
  return <>
    <button className="py-3 text-left underline" type="button" disabled={value==="loading"} onClick={read}>
      {value==="loading"?"Đang đối chiếu…":"Đối chiếu mọi điều chỉnh cùng chứng từ gốc"}
    </button>
    {value==="failed"&&<p role="status">Chưa đối chiếu được nhóm chứng từ. Vui lòng đọc lại sổ chi.</p>}
    {value && typeof value==="object" && <section aria-label="Điều chỉnh qua nhiều ngày" className="space-y-1 py-2">
      <p className="font-semibold">{EXPENSE_CATEGORY_LABELS[row.category]} · {value.rows.length} chứng từ đến hết ngày nghiệp vụ {journal.day}</p>
      <p>Đã trả sau điều chỉnh · {BigInt(value.paid).toLocaleString("vi-VN")} ₫</p>
      <p>Chưa trả · {BigInt(value.unpaid).toLocaleString("vi-VN")} ₫</p>
      <p>Tra cứu lúc <ClubTime at={value.asOf} zone={zone}/>. Không cộng lại vào tổng ngày hoặc lương.</p>
      <details>
        <summary className="cursor-pointer py-3">Xem chứng từ và từng lần điều chỉnh</summary>
        <ol className="divide-y divide-white/10">{value.rows.map(x=><li key={x.id} className="py-2">
          <p>{x.adjusts?"Điều chỉnh":"Gốc"} · {x.id}</p>
          {x.adjusts&&<p>Điều chỉnh cho {x.adjusts}</p>}
          <p>{x.paid?"Đã trả":"Chưa trả"} · {x.amount.toLocaleString("vi-VN")} ₫ · <ClubTime at={x.at} zone={zone}/></p>
        </li>)}</ol>
      </details>
    </section>}
  </>;
}

function PriorExpense({journal,row,start,endExclusive,zone,onDenied}:ExpenseReviewProps & {row:ExpenseRows[number]}) {
  const [prior,setPrior]=useState<z.infer<typeof priorExpense>[]|"loading"|"failed"|null>(null);
  async function read() {
    setPrior("loading");
    try {
      const {supabase}=await import("@/integrations/supabase/client");
      const {data,error,status}=await supabase.rpc("assistant_tour_expense_chain" as never,{
        p_club:journal.club,p_day:journal.day,p_revision:journal.revision,p_tour:journal.tour,p_correction:row.id,
      } as never);
      if(status===401 || status===403 || error?.code==="42501") return onDenied();
      if(error) throw error;
      const chain=z.array(priorExpense).min(1).parse(data);
      const seen=new Set(journal.rows.map(x=>x.id));
      for(const [i,r] of chain.entries()) {
        const child=i===0?row:chain[i-1];
        if(r.club!==journal.club || r.day!==journal.day || r.revision!==journal.revision ||
          r.tour!==journal.tour || r.correction!==child.id || r.id!==child.adjusts ||
          seen.has(r.id) || !(Date.parse(r.at)<Date.parse(start))) throw Error("Prior receipt mismatch");
        seen.add(r.id);
      }
      if(chain[chain.length-1].adjusts!==null) throw Error("Incomplete expense chain");
      setPrior(chain);
    } catch { setPrior("failed"); }
  }
  return <>
    <button type="button" className="py-3 underline" disabled={prior==="loading"} onClick={read}>
      {prior==="loading"?"Đang tra chứng từ…":"Tra chứng từ trước kỳ"}
    </button>
    {prior==="failed" && <p role="status">Chưa xác minh được chứng từ trước kỳ.</p>}
    {prior && typeof prior==="object" && <div className="border-l-2 border-white/30 pl-3">
      <p>Chỉ để đối chiếu. Các khoản trước kỳ không tính vào tổng ngày đang xem.</p>
      <ol className="divide-y divide-white/10">
        {prior.map(x=><li key={x.id} className="py-2">
          <p>{x.adjusts?"Điều chỉnh trước kỳ":"Chứng từ gốc"} · {x.id}</p>
          <p>{EXPENSE_CATEGORY_LABELS[x.category]} · {x.paid?"Đã trả":"Chưa trả"} · {x.amount.toLocaleString("vi-VN")} ₫</p>
          <p>Phát sinh lúc <ClubTime at={x.at} zone={zone} /></p>
          {x.category!==row.category && <p className="text-amber-200">Khác loại chi với điều chỉnh đang xem.</p>}
        </li>)}
      </ol>
      <ExpenseFamily {...{journal,row,start,endExclusive,zone,onDenied,prior}}/>
    </div>}
  </>;
}

function paidExpenseChains(rows:ExpenseRows,issues:Map<string,string>) {
  const adjustments=new Map<string,ExpenseRows>();
  for (const row of rows) {
    if (row.adjusts) {
      const list=adjustments.get(row.adjusts);
      if (list) list.push(row);
      else adjustments.set(row.adjusts,[row]);
    }
  }
  const adjusted=new Map<string,bigint>();
  const linked=new Set<string>();
  for (const row of rows) {
    if (!row.paid || row.adjusts) continue;
    if (row.category==="salary_topup") linked.add(row.id);
    // Unique IDs and one parent per correction make rooted chains disjoint.
    // Ignore corrections whose original is outside the reporting day.
    const chain=adjustments.get(row.id);
    if (!chain) continue;
    let net=BigInt(row.amount);
    let complete=true;
    for (const change of chain) {
      if (issues.get(change.id)) complete=false;
      if (change.paid) {
        net+=BigInt(change.amount);
        if (row.category==="salary_topup") linked.add(change.id);
      }
      for (const child of adjustments.get(change.id)??[]) chain.push(child);
    }
    if (!complete) continue;
    adjusted.set(row.id,net);
  }
  return {adjustments,adjusted,linked};
}

type ExpenseReviewProps={journal:z.infer<typeof expenses>;zone:string;start:string;endExclusive:string;onDenied:()=>void};
function ExpenseReview(props:ExpenseReviewProps) {
  const {journal,zone}=props;
  const byReceipt=new Map(journal.ptReceipts.map(w=>[w.id,w]));
  const inDay=new Set(journal.rows.map(x=>x.id));
  const issues=correctionIssues(journal.rows);
  const pending=journal.rows.filter(x=>issues.get(x.id));
  // Amounts are search keys only. Neither source carries a shared payment ID.
  const groups=new Map<number,{wages:typeof journal.ptReceipts;items:typeof journal.rows}>();
  for (const wage of journal.ptReceipts) {
    const group=groups.get(wage.amount);
    if (group) group.wages.push(wage);
    else groups.set(wage.amount,{wages:[wage],items:[]});
  }
  const {adjustments,adjusted,linked}=paidExpenseChains(journal.rows,issues);
  const supplements=journal.rows.filter(row=>row.paid && row.category==="salary_topup");
  for (const row of journal.rows) {
    if (!row.paid || row.adjusts) continue;
    groups.get(row.amount)?.items.push(row);
    const net=adjusted.get(row.id);
    if (net!==undefined && net!==BigInt(row.amount) && net>0 && net<=BigInt(Number.MAX_SAFE_INTEGER))
      groups.get(Number(net))?.items.push(row);
  }
  const matches=[...groups].filter(([,g])=>g.items.length);
  // Compare entire batches only. Every paid correction must belong to a paid
  // supplement in this journal, and that chain must not cross categories.
  const split=supplements.filter(x=>!x.adjusts).length>1;
  const complete=linked.size===supplements.length &&
    supplements.every(x=>linked.has(x.id) && !issues.get(x.id));
  const total=supplements.reduce((sum,x)=>sum+BigInt(x.amount),BigInt(0));
  const batch=complete && journal.ptPaid!==null && (journal.ptReceipts.length>1 || split) &&
    total===BigInt(journal.ptPaid);
  const candidates=batch ? journal.ptReceipts : complete && split && total>0
    ? journal.ptReceipts.filter(w=>BigInt(w.amount)===total) : [];
  return <>
    {!!journal.ptMonths?.length && <section aria-label="Phiếu bán thời gian cần đối chiếu với lương tháng"
      className="space-y-2 rounded-lg border border-amber-200/30 p-3">
      <h4 className="font-semibold text-amber-200">Phiếu bán thời gian cần đối chiếu với lương tháng</h4>
      <p>Giờ làm trên phiếu nằm một phần hoặc toàn bộ trong kỳ lương của cùng dealer theo giờ Việt Nam. Đối chiếu theo giờ làm, không theo ngày trả. Chưa đủ căn cứ kết luận trả trùng. Tổng đã trả giữ nguyên.</p>
      <ol className="max-h-64 divide-y divide-white/10 overflow-auto [overflow-wrap:anywhere]">
        {journal.ptMonths.map(m=><li key={m.id} className="py-2">
          <p>Kỳ {m.from} – {m.to} · {m.status?periodLabels[m.status]:"Chưa rõ trạng thái"} · {m.id}</p>
          {m.receipts.map(id=><p key={id}>Phiếu {id} · {byReceipt.get(id)!.amount.toLocaleString("vi-VN")} ₫</p>)}
        </li>)}
      </ol>
    </section>}
    {!!journal.ptOverlaps?.length && <section aria-label="Phiếu lương có giờ giao nhau"
      className="space-y-2 rounded-lg border border-amber-200/30 p-3">
      <h4 className="font-semibold text-amber-200">Cần kiểm tra · {journal.ptOverlaps.length} cặp phiếu lương có giờ giao nhau</h4>
      <p>Hai phiếu trong mỗi cặp ghi nhận một phần thời gian làm việc của cùng dealer trong cùng ca. Chưa đủ căn cứ kết luận trả trùng. Tổng đã trả vẫn tính mỗi phiếu một lần.</p>
      <ol className="max-h-64 divide-y divide-white/10 overflow-auto [overflow-wrap:anywhere]">
        {journal.ptOverlaps.map(pair=><li key={pair.join(":")} className="py-2">
          {pair.map((id:string)=>{
            const receipt=byReceipt.get(id)!;
            return <p key={id}>{receipt.amount.toLocaleString("vi-VN")} ₫ · <ClubTime at={receipt.at} zone={zone} /> · {id}</p>;
          })}
        </li>)}
      </ol>
    </section>}
    {pending.length>0 && <section aria-label="Điều chỉnh cần kiểm tra" className="rounded-lg border border-amber-200/30 p-3">
      <h4 className="font-semibold text-amber-200">Cần kiểm tra {pending.length} điều chỉnh đã trả</h4>
      <p>Sổ chi vẫn giữ các khoản này. Hãy tra chứng từ liên quan trước khi so với lương dealer.</p>
      <ul className={"divide-y divide-white/10 [overflow-wrap:anywhere]"+(pending.length>1?" max-h-72 overflow-auto":"")}>
        {pending.map(x=><li key={x.id} className="py-2">
          <p className="font-medium">{issues.get(x.id)}</p>
          <p>{EXPENSE_CATEGORY_LABELS[x.category]} · {x.amount.toLocaleString("vi-VN")} ₫ · <ClubTime at={x.at} zone={zone} /></p>
          <p>Điều chỉnh · {x.id}</p>
          <p>Chứng từ liên quan · {x.adjusts}</p>
          {x.adjusts && !inDay.has(x.adjusts) && <PriorExpense {...props} row={x} />}
        </li>)}
      </ul>
    </section>}
    {(matches.length>0 || candidates.length>0) && <section aria-label="Đối chiếu sổ chi và lương dealer" className="rounded-lg border border-amber-200/30 p-3">
    <h4 className="font-semibold text-amber-200">Cần đối chiếu khoản đã trả cùng số tiền</h4>
    <p>So phiếu lương cùng giải với số tiền gốc và số đã điều chỉnh trong ngày. Chỉ tính các khoản đã trả. Chưa có mã chung để xác nhận trùng. Không cộng hai nguồn hoặc tự loại khoản chi.</p>
    {candidates.length>0 && <details>
      <summary className="cursor-pointer py-3">{batch
        ? "Tổng bổ sung lương bằng tổng lương dealer · "+total.toLocaleString("vi-VN")+" ₫"
        : "Tổng bổ sung lương · "+total.toLocaleString("vi-VN")+" ₫ · "+candidates.length+" phiếu cùng số tiền"}</summary>
      <p>{batch
        ? "So toàn bộ khoản bổ sung lương đã trả sau điều chỉnh với các phiếu lương dealer bán thời gian của giải trong ngày."
        : "So tổng bổ sung lương đã trả sau điều chỉnh với từng phiếu bên dưới. Mỗi phiếu khớp riêng, không cộng các phiếu lại."} Một khoản có thể xuất hiện cả ở phần so từng chứng từ.</p>
      <ul className="max-h-72 overflow-auto [overflow-wrap:anywhere]">
        {supplements.map(x=><li key={"expense:"+x.id} className="py-2">
          <p>{x.adjusts?"Điều chỉnh bổ sung lương":"Bổ sung lương"} · {x.amount.toLocaleString("vi-VN")} ₫ · {x.id}</p>
          <ClubTime at={x.at} zone={zone} />
        </li>)}
        {candidates.map(w=><li key={"wage:"+w.id} className="py-2">
          <p>Phiếu dealer · {w.amount.toLocaleString("vi-VN")} ₫ · {w.id}</p>
          <ClubTime at={w.at} zone={zone} />
        </li>)}
      </ul>
    </details>}
    {matches.map(([amount,{items,wages}])=><details key={amount}>
      <summary className="cursor-pointer py-3">{amount.toLocaleString("vi-VN")} ₫ · {items.length} chứng từ chi · {wages.length} phiếu lương</summary>
      <ul className="max-h-72 overflow-auto [overflow-wrap:anywhere]">
        {items.map(x=><li key={"expense:"+x.id} className="py-2">
          <p>Sổ chi · {EXPENSE_CATEGORY_LABELS[x.category]} · {x.id}</p>
          <ClubTime at={x.at} zone={zone} />
          {adjusted.has(x.id) && <p>Gốc {x.amount.toLocaleString("vi-VN")} ₫ · Sau điều chỉnh đã trả trong ngày {adjusted.get(x.id)?.toLocaleString("vi-VN")} ₫</p>}
          {adjustments.get(x.id)?.map(a=><p key={a.id}>Điều chỉnh trong ngày · {a.paid?"Đã trả":"Chưa trả"} · {a.amount.toLocaleString("vi-VN")} ₫ · {a.id}</p>)}
        </li>)}
        {wages.map(w=><li key={"wage:"+w.id} className="py-2">
          <p>Lương dealer · {w.id}</p>
          <ClubTime at={w.at} zone={zone} />
        </li>)}
      </ul>
    </details>)}
    </section>}
  </>;
}

const micros=z.number().int().safe().nonnegative();
const tableHours=z.object({
  club:z.string(),day:z.string(),revision:z.number().int(),tour:z.string().uuid(),
  asOf:z.string().datetime({offset:true}),openUs:micros.nullable(),coveredUs:micros.nullable(),
  sessions:z.array(z.object({
    session:z.string().uuid(),openUs:micros.positive(),coveredUs:micros,assignments:z.array(z.string().uuid()),
    basis:z.array(z.object({assignment:z.string().uuid(),us:micros.positive(),exclusive:z.boolean()}).strict()).optional(),
  }).strict()),
  pending:z.array(z.object({session:z.string().uuid(),reason:z.enum(["open","conflict"])}).strict()),
}).strict().refine(r=>{
  const ids=[...r.sessions,...r.pending].map(x=>x.session);
  const assignments=r.sessions.flatMap(x=>x.assignments);
  if(new Set(ids).size!==ids.length || new Set(assignments).size!==assignments.length ||
    r.sessions.some(x=>x.coveredUs>x.openUs || Boolean(x.coveredUs)!==Boolean(x.assignments.length)))return false;
  if(r.sessions.some(x=>x.basis) && r.sessions.some(x=>!x.basis ||
    x.basis.length!==x.assignments.length || x.basis.some((b,i)=>b.assignment!==x.assignments[i]) ||
    x.basis.reduce((sum,b)=>sum+b.us,0)!==x.coveredUs))return false;
  if(r.pending.length || !r.sessions.length)return r.openUs===null && r.coveredUs===null;
  return r.sessions.reduce((n,x)=>n+x.openUs,0)===r.openUs &&
    r.sessions.reduce((n,x)=>n+x.coveredUs,0)===r.coveredUs;
});

function elapsed(us:number|bigint) {
  const minutes=BigInt(us)/60000000n, rest=Number(BigInt(us)%60000000n);
  if(!rest)return minutes+" phút";
  return (minutes?minutes+" phút ":"")+(rest/1000000).toLocaleString("vi-VN",{maximumFractionDigits:6})+" giây";
}

const dayStamp=z.string().datetime({offset:true});
const tourBaseDays=z.object({
  club:z.string(),day:z.string().date(),revision:micros.positive(),tour:z.string().uuid(),
  endExclusive:dayStamp,asOf:dayStamp,assignments:micros,verified:micros,pendingDays:micros,
  amount:z.string().regex(/^(0|[1-9]\d*)$/).nullable(),
  days:z.array(z.object({
    day:z.string().date(),revision:micros.positive(),start:dayStamp,endExclusive:dayStamp,pending:micros,
    items:z.array(z.object({
      assignment:z.string().uuid(),session:z.string().uuid(),period:z.string().uuid(),payroll:z.string().uuid(),
      us:micros.positive(),amount:micros,
    }).strict()),
  }).strict()),
}).strict();

const dealerDays=z.object({
  base:tourBaseDays,partTimeAssignments:micros,conflict:z.boolean(),subtotal:tourBaseDays.shape.amount,
  receipts:z.array(z.object({
    id:z.string().uuid(),day:z.string().date(),revision:micros.positive(),at:dayStamp,amount:micros.positive(),
    sessions:z.array(z.string().uuid()).min(1),assignments:z.array(z.string().uuid()),
  }).strict()),
}).strict();

function checkDealerDays(result:z.infer<typeof dealerDays>,monthly:Map<string,unknown>,salary:bigint){
  const {base,receipts,partTimeAssignments,conflict,subtotal}=result;
  const ids=new Set<string>(),assignments=new Set<string>();
  let total=salary;
  for(const receipt of receipts){
    const d=base.days.find(x=>x.day===receipt.day);
    const at=Date.parse(receipt.at);
    if(!d||receipt.revision!==d.revision||!(at>=Date.parse(d.start)&&at<Date.parse(d.endExclusive))||
      ids.has(receipt.id)||new Set(receipt.sessions).size!==receipt.sessions.length||
      new Set(receipt.assignments).size!==receipt.assignments.length)throw Error("receipt");
    ids.add(receipt.id);
    total+=BigInt(receipt.amount);
    for(const id of receipt.assignments)assignments.add(id);
  }
  if(subtotal!==null&&(conflict||!base.assignments||base.pendingDays||
    base.verified!==monthly.size||partTimeAssignments!==assignments.size||
    base.verified+partTimeAssignments!==base.assignments||
    receipts.some(x=>!x.assignments.length)||[...assignments].some(id=>monthly.has(id))||
    total!==BigInt(subtotal)))throw Error("dealer subtotal");
}

function TourBaseDays({club,day,revision,tour,start,endExclusive,zone,onDenied}:Scope & {tour:string}){
  const withReceipts=import.meta.env.VITE_ASSISTANT_TOUR_DEALER_DAYS==="true";
  const [result,setResult]=useState<(z.infer<typeof tourBaseDays>&{mixed?:z.infer<typeof dealerDays>})|"loading"|"failed"|null>(null);
  async function read(){
    setResult("loading");
    try{
      const {supabase}=await import("@/integrations/supabase/client");
      const {data,error,status}=await supabase.rpc((withReceipts?"assistant_tour_dealer_days":"assistant_tour_base_days") as never,{
        p_club:club,p_day:day,p_revision:revision,p_tour:tour,
      } as never);
      if(status===401||status===403||error?.code==="42501")return onDenied();
      if(error)throw error;
      const mixed=withReceipts?dealerDays.parse(data):undefined;
      const r=mixed?.base??tourBaseDays.parse(data);
      const cutoff=Date.parse(endExclusive);
      if(r.club!==club||r.tour!==tour||r.day!==day||r.revision!==revision||
        Date.parse(r.endExclusive)!==cutoff||!(Date.parse(r.asOf)>=cutoff)||r.verified>r.assignments||
        r.pendingDays!==r.days.filter(d=>d.pending>0).length)throw Error("scope");
      const seen=new Map<string,{session:string;stop:number}>();
      let total=0n;
      for(const [index,d] of r.days.entries()){
        const previous=r.days[index-1],lo=Date.parse(d.start),stop=Date.parse(d.endExclusive);
        if(!(lo<stop&&stop<=cutoff)||d.day>day||
          (d.day===day&&(d.revision!==revision||stop!==cutoff||lo!==Date.parse(start)))||
          (previous&&(previous.day>=d.day||Date.parse(previous.endExclusive)>lo)))throw Error("day");
        for(const item of d.items){
          const last=seen.get(item.assignment);
          if(last&&(last.session!==item.session||last.stop!==lo))throw Error("assignment");
          seen.set(item.assignment,{session:item.session,stop});
          total+=BigInt(item.amount);
        }
      }
      if(r.amount!==null&&(!r.assignments||r.pendingDays||r.verified!==r.assignments||
        seen.size!==r.assignments||total!==BigInt(r.amount)))throw Error("subtotal");
      if(mixed)checkDealerDays(mixed,seen,total);
      setResult({...r,mixed});
    }catch{setResult("failed");}
  }
  return <section aria-label="Lương đứng bàn qua các ngày" className="space-y-2 text-sm [overflow-wrap:anywhere]">
    <button type="button" className="py-3 underline" disabled={result==="loading"} onClick={read}>
      {result==="loading"?"Đang đối chiếu…":"Đối chiếu lương đứng bàn qua các ngày"}
    </button>
    {result==="failed"&&<p role="alert">Chưa xác minh được lương qua các ngày.</p>}
    {result&&typeof result==="object"&&<>
      {result.mixed?<p>Đến trước <ClubTime at={endExclusive} zone={zone}/> ({zone}) · {result.assignments} phân công. Đã đối chiếu {result.verified} với lương cơ bản và {result.mixed.partTimeAssignments} với phiếu bán thời gian.</p>:
      <p>Đã xác minh {result.verified}/{result.assignments} phân công đến trước <ClubTime at={endExclusive} zone={zone}/> ({zone}).</p>}
      {result.mixed?<>{result.mixed.subtotal===null?<p>Chưa đủ dữ liệu để cộng lương qua các ngày.</p>:
        <p className="font-semibold">Lương đứng bàn và phiếu bán thời gian · {BigInt(result.mixed.subtotal).toLocaleString("vi-VN")} ₫</p>}
        {result.mixed.conflict&&<p role="alert">Cần kiểm tra phiếu trùng giờ hoặc trùng kỳ lương.</p>}
        <p>Giờ chờ giữ ở cấp ngày. Chưa gồm tăng ca và điều chỉnh lương tháng. Không cộng lại các khoản đã tính trong ngày.</p>
      </>:<>{result.amount===null?<p>Chưa đủ dữ liệu để cộng lương qua các ngày.</p>:
        <p className="font-semibold">Lương cơ bản đứng bàn đến hết ngày · {BigInt(result.amount).toLocaleString("vi-VN")} ₫</p>}
      <p>Đã gồm phần của ngày đang xem. Không cộng lại vào chi phí ngày. Giờ chờ giữ ở cấp ngày, chưa gồm tăng ca và phiếu bán thời gian.</p></>}
      {result.days.map(d=><details key={d.day}>
        <summary className="cursor-pointer py-2">{d.day} · Bản {d.revision} · {d.items.length} phân công lương cơ bản{result.mixed&&" · "+result.mixed.receipts.filter(r=>r.day===d.day).length+" phiếu bán thời gian"}</summary>
        {d.pending>0&&<p>Còn {d.pending} dòng lương cần đối chiếu trong ngày.</p>}
        {d.items.map(i=><div key={i.assignment} className="mb-2">
          <p>{elapsed(i.us)} · {i.amount.toLocaleString("vi-VN")} ₫</p>
          <p>Phân công {i.assignment} · Phiên bàn {i.session}</p>
          <p>Kỳ {i.period} · Dòng lương {i.payroll}</p>
        </div>)}
        {result.mixed?.receipts.filter(r=>r.day===d.day).map(r=><div key={r.id} className="mb-2">
          <p>Phiếu bán thời gian · {r.amount.toLocaleString("vi-VN")} ₫ · <ClubTime at={r.at} zone={zone}/></p>
          <p>Mã phiếu {r.id}</p>
          {r.assignments.map(id=><p key={id}>Phân công {id}</p>)}
          {r.sessions.map(id=><p key={id}>Phiên bàn {id}</p>)}
        </div>)}
      </details>)}
    </>}
  </section>;
}

function TourTableHours({club,day,revision,tour,endExclusive,zone,onDenied}: Scope & {tour:string}) {
  const [result,setResult]=useState<z.infer<typeof tableHours> | "loading" | "failed" | null>(null);
  async function read() {
    setResult("loading");
    try {
      const {supabase}=await import("@/integrations/supabase/client");
      const {data,error,status}=await supabase.rpc("assistant_tour_table_hours" as never,{
        p_club:club,p_day:day,p_revision:revision,p_tour:tour,
      } as never);
      if(status===401 || status===403 || error?.code==="42501")return onDenied();
      if(error)throw error;
      const r=tableHours.parse(data);
      if(r.club!==club || r.day!==day || r.revision!==revision || r.tour!==tour ||
        !(Date.parse(r.asOf)>=Date.parse(endExclusive)))throw Error("scope");
      setResult(r);
    } catch {setResult("failed");}
  }
  const exclusive=result && typeof result==="object" && result.sessions[0]?.basis
    ? result.sessions.flatMap(x=>x.basis??[]).reduce((n,b)=>b.exclusive?n+b.us:n,0) : null;
  return <section aria-label="Giờ bàn theo giải" className="space-y-2 text-sm">
    <button type="button" className="py-2 text-left underline" disabled={result==="loading"} onClick={read}>
      Đối chiếu giờ bàn và ca dealer
    </button>
    {result==="loading" && <p role="status">Đang đối chiếu…</p>}
    {result==="failed" && <p role="alert">Chưa xác minh được giờ bàn của giải.</p>}
    {result && typeof result==="object" && <>
      <p>Ngày nghiệp vụ {day} · Tra cứu lúc <ClubTime at={result.asOf} zone={zone} /> ({zone})</p>
      {result.pending.length>0 ? <>
        <p>Chưa cộng giờ bàn. Cần kiểm tra các phiên sau.</p>
        {result.pending.map(x=><div key={x.session}>
          <p>{x.reason==="open"?"Phiên bàn chưa đóng":"Cần kiểm tra phân công hoặc chấm công"}</p>
          <p className="break-all">Mã phiên · {x.session}</p>
        </div>)}
      </> : result.openUs!==null && result.coveredUs!==null ? <>
        <p>Thời gian mở bàn · {elapsed(result.openUs)}</p>
        <p>Có phân công dealer · {elapsed(result.coveredUs)}</p>
        <p>Chưa có phân công khớp · {elapsed(result.openUs-result.coveredUs)}</p>
        {exclusive!==null && <div className="border-l-2 border-emerald-300/40 pl-3">
          <p>Ca chỉ phục vụ giải trong ngày · {elapsed(exclusive)}</p>
          <p>Ca cần đối chiếu thêm · {elapsed(result.coveredUs-exclusive)}</p>
          <p>Chỉ tính giờ đứng bàn. Ca qua ngày hoặc có phân công ngoài giải cần đối chiếu riêng.</p>
        </div>}
        <p>Chỉ tính thời gian trong ngày của giải. Chưa phân bổ lương.</p>
        <details>
          <summary className="cursor-pointer py-2">Xem {result.sessions.length} phiên bàn</summary>
          <div className="max-h-72 space-y-2 overflow-y-auto break-all">
            {result.sessions.map(x=><div key={x.session}>
              <p>Mã phiên · {x.session}</p>
              <p>Mở {elapsed(x.openUs)} · Có dealer {elapsed(x.coveredUs)}</p>
              {x.assignments.map((id,i)=><div key={id}>
                <p>Mã phân công · {id}</p>
                {x.basis && <p>{x.basis[i].exclusive?"Chỉ giải này":"Cần đối chiếu"} · {elapsed(x.basis[i].us)}</p>}
              </div>)}
            </div>)}
          </div>
        </details>
      </> : <p>Chưa có phiên bàn của giải trong ngày.</p>}
    </>}
  </section>;
}

function TourExpenses({club,day,revision,tour,start,endExclusive,zone,onDenied}: Scope & {tour:string}) {
  const [result,setResult]=useState<z.infer<typeof expenses> | "loading" | "failed" | null>(null);
  async function read() {
    setResult("loading");
    try {
      const {supabase}=await import("@/integrations/supabase/client");
      const {data,error,status}=await supabase.rpc("assistant_tour_expense_groups" as never,{
        p_club:club,p_day:day,p_revision:revision,p_tour:tour,
      } as never);
      if (status===401 || status===403 || error?.code==="42501") return onDenied();
      if (error) throw error;
      const r=expenses.parse(data);
      if (r.club!==club || r.day!==day || r.revision!==revision || r.tour!==tour ||
        Date.parse(r.asOf)<Date.parse(endExclusive) ||
        new Set(r.rows.map(x=>x.id)).size!==r.rows.length ||
        r.rows.some(x=>Date.parse(x.at)<Date.parse(start) || Date.parse(x.at)>=Date.parse(endExclusive) || x.adjusts===x.id))
        throw Error("Invalid expense scope");
      if (r.categories) {
        for (const key of EXPENSE_CATEGORIES) {
          const rows=r.rows.filter(x=>x.category===key);
          const group=r.categories[key];
          if (!rows.length && !group) continue;
          if (!group || rows.length!==group.count ||
            rows.reduce((n,x)=>x.paid?n+BigInt(x.amount):n,0n)!==BigInt(group.paid) ||
            rows.reduce((n,x)=>x.paid?n:n+BigInt(x.amount),0n)!==BigInt(group.unpaid))
            throw Error("Expense category mismatch");
        }
      }
      const ptSum=r.ptReceipts.reduce((sum,x)=>sum+BigInt(x.amount),BigInt(0));
      if (new Set(r.ptReceipts.map(x=>x.id)).size!==r.ptReceipts.length ||
        r.ptReceipts.some(x=>Date.parse(x.at)<Date.parse(start) || Date.parse(x.at)>=Date.parse(endExclusive)) ||
        (r.ptReceipts.length ? r.ptPaid===null || BigInt(r.ptPaid)!==ptSum : r.ptPaid!==null))
        throw Error("Invalid PT receipts");
      if (r.ptMonths) {
        const ids=new Set(r.ptReceipts.map(x=>x.id));
        if (new Set(r.ptMonths.map(m=>m.id)).size!==r.ptMonths.length ||
          r.ptMonths.some(m=>m.from>m.to || new Set(m.receipts).size!==m.receipts.length ||
            m.receipts.some(id=>!ids.has(id)))) throw Error("Invalid PT month");
      }
      if (r.ptOverlaps) {
        const byId=new Map(r.ptReceipts.map(x=>[x.id,new Set(x.sessions)]));
        const seen=new Set<string>();
        for (const [a,b] of r.ptOverlaps) {
          const key=a+":"+b;
          if (a>=b || seen.has(key) || !byId.has(a) || !byId.has(b) ||
            ![...byId.get(a)!].some(session=>byId.get(b)!.has(session)))
            throw Error("Invalid PT overlap");
          seen.add(key);
        }
      }
      for (const key of ["paid","unpaid"] as const) {
        const total=r[key];
        const sum=r.rows.reduce((n,x)=>x.paid===(key==="paid")?n+BigInt(x.amount):n,BigInt(0));
        if (r.rows.length ? total===null || BigInt(total)!==sum : total!==null) throw Error("Expense total mismatch");
      }
      setResult(r);
    } catch { setResult("failed"); }
  }
  return <section className="text-sm">
    <button type="button" className="py-3 underline" onClick={read} disabled={result==="loading"}>
      {result==="loading"?"Đang đọc sổ chi…":"Xem sổ chi theo giải trong ngày"}
    </button>
    {result==="failed" && <p>Chưa xác minh được sổ chi theo giải.</p>}
    {result && typeof result==="object" && <div className="space-y-2">
      <p>Ngày nghiệp vụ {day} · Tra cứu lúc <ClubTime at={result.asOf} zone={zone} /> ({zone})</p>
      <p>Chỉ gồm chứng từ ghi riêng cho giải, loại chi chung và chi theo series. Chưa phân bổ chi phí cho AI.</p>
      <DealerBasePay journal={result} club={club} day={day} revision={revision} zone={zone} endExclusive={endExclusive} onDenied={onDenied}/>
      <ExpenseReview journal={result} zone={zone} start={start} endExclusive={endExclusive} onDenied={onDenied} />
      {result.rows.length===0 ? <p>Chưa có chứng từ chi riêng cho giải trong ngày.</p> : <>
        <p>Đã trả · {result.paid?.toLocaleString("vi-VN")} ₫</p>
        <p>Chưa trả · {result.unpaid?.toLocaleString("vi-VN")} ₫</p>
        {result.categories && <section aria-label="Chi theo loại" className="space-y-2 rounded-lg border border-white/10 p-3">
          <h4 className="font-semibold">Chi theo loại</h4>
          <p>Đã gồm điều chỉnh ghi trong ngày, kể cả khi chứng từ gốc thuộc ngày trước. Chưa cộng phiếu lương dealer.</p>
          {EXPENSE_CATEGORIES.map(key=>{
            const group=result.categories?.[key];
            return group && <details key={key} className="border-t border-white/10 tabular-nums">
              <summary className="cursor-pointer py-3">
                <span>{EXPENSE_CATEGORY_LABELS[key]} · {group.count} chứng từ</span>
                <span className="block">Đã trả {group.paid.toLocaleString("vi-VN")} ₫ · Chưa trả {group.unpaid.toLocaleString("vi-VN")} ₫</span>
              </summary>
              <ul className="max-h-52 overflow-auto break-all">
                {result.rows.filter(x=>x.category===key).map(x=><li key={x.id} className="pb-2">
                  <p>{x.adjusts?"Điều chỉnh":"Khoản chi"} · {x.amount.toLocaleString("vi-VN")} ₫ · {x.id}</p>
                  <p>{x.paid?"Đã trả":"Chưa trả"} · <ClubTime at={x.at} zone={zone}/></p>
                  {x.adjusts && <p>Tham chiếu · {x.adjusts}</p>}
                </li>)}
              </ul>
            </details>;
          })}
        </section>}
        <details>
          <summary className="cursor-pointer py-2">Xem {result.rows.length} chứng từ chi</summary>
          <ul className="max-h-64 overflow-auto break-all">
            {result.rows.map(x=><li key={x.id} className="py-2">
              <p>{EXPENSE_CATEGORY_LABELS[x.category]} · {x.paid?"Đã trả":"Chưa trả"} · {x.amount.toLocaleString("vi-VN")} ₫</p>
              <ClubTime at={x.at} zone={zone} />
              <p>Chứng từ chi · {x.id}</p>
              {x.adjusts && <p>Điều chỉnh cho · {x.adjusts}</p>}
            </li>)}
          </ul>
        </details>
      </>}
      {result.ptPaid===null ? <p>Chưa có phiếu lương dealer bán thời gian đủ căn cứ để gắn với giải.</p> : <>
        <p>Lương dealer bán thời gian đã trả · {result.ptPaid.toLocaleString("vi-VN")} ₫</p>
        <p>Mỗi phiếu chỉ tính một lần, kể cả khi đổi bàn. Chỉ tính ca làm riêng cho giải, đã trả trong ngày và có phiên bàn đã đóng xác nhận đủ giờ trả lương. Giữ riêng để tránh cộng trùng với sổ chi.</p>
        <details>
          <summary className="cursor-pointer py-2">Xem {result.ptReceipts.length} phiếu lương</summary>
          <ul className="max-h-64 overflow-auto break-all">
            {result.ptReceipts.map(x=><li key={x.id} className="py-2">
              <p>{x.amount.toLocaleString("vi-VN")} ₫ · <ClubTime at={x.at} zone={zone} /></p>
              <p>Phiếu lương · {x.id}</p>
              {x.sessions.map(session=><p key={session}>Phiên bàn · {session}</p>)}
            </li>)}
          </ul>
        </details>
      </>}
    </div>}
  </section>;
}

export default function BotTours({ bot, sources, ...scope }: Scope & { bot: string[]; sources: unknown }) {
  if (!bot.length) return null;
  const groups=dailyTourGroups(bot,sources);
  if (!groups) return <p>Chưa có liên kết đăng ký với giải.</p>;
  return <section className="space-y-2 break-words">
    <h4 className="font-semibold">Đối chiếu giải có đăng ký qua bot</h4>
    <p>Phí qua bot được đối soát tại thời điểm tra cứu, chưa trừ chi phí. Bản chốt toàn giải gồm mọi kênh và có thể bao gồm nhiều ngày. Hai số này có thể trùng nhau, không cộng gộp.</p>
    <details className="text-sm">
      <summary className="cursor-pointer py-2">Chưa tính biên đóng góp của giải</summary>
      <p>Cần đối chiếu phần phí CLB giữ lại và thu khác với khoản bù bảo đảm, lương dealer, quản lý sàn, thu ngân, chi phí tiếp thị và các chi phí trực tiếp khác của giải.</p>
      <p>Giá vốn món tặng và đơn bán dưới giá vốn chỉ tính ở cấp ngày của CLB.</p>
      <p>Quỹ thưởng thuộc về người chơi. Biên đóng góp chưa trừ chi phí vận hành chung.</p>
    </details>
    {Array.from(groups, ([tour, ids]) => <details key={tour}>
      <summary className="cursor-pointer break-all">Giải {tour} · {ids.length} lượt qua bot</summary>
      {ids.map(id => <p className="break-all" key={id}>Đăng ký {id}</p>)}
      <BotFees {...scope} tour={tour} ids={ids} />
      <TourFees tour={tour} onDenied={scope.onDenied} zone={scope.zone} />
      {import.meta.env.VITE_ASSISTANT_TOUR_FUNDING==="true" &&
        <TourFunding key={JSON.stringify([scope.club,scope.day,scope.revision,tour])} {...scope} tour={tour} />}
      <TourExpenses {...scope} tour={tour} />
      {import.meta.env.VITE_ASSISTANT_TOUR_BASE_DAYS==="true"&&<TourBaseDays {...scope} tour={tour}/>}
      <TourTableHours {...scope} tour={tour} />
    </details>)}
  </section>;
}

const basePay=z.object({
  club:z.string(),day:z.string().date(),revision:z.number().int(),asOf:z.string().datetime({offset:true}),
  pending:micros,rows:z.array(z.object({
    payroll:z.string().uuid(),period:z.string().uuid(),from:z.string().date(),to:z.string().date(),
    base:micros,periodUs:micros.positive(),dayUs:micros.positive(),dayAmount:micros,unassignedUs:micros,unassigned:micros,
    items:z.array(z.object({
      assignment:z.string().uuid(),session:z.string().uuid(),tour:z.string().uuid().nullable(),us:micros.positive(),amount:micros,
    }).strict()),
  }).strict()),
}).strict().refine(r=>{
  const ids=r.rows.flatMap(x=>x.items.map(i=>i.assignment));
  return new Set(ids).size===ids.length && new Set(r.rows.map(x=>x.payroll)).size===r.rows.length &&
    r.rows.every(x=>x.from<=x.to && x.dayUs<=x.periodUs && x.dayAmount<=x.base &&
      x.items.reduce((n,i)=>n+i.us,x.unassignedUs)===x.dayUs &&
      x.items.reduce((n,i)=>n+i.amount,x.unassigned)===x.dayAmount);
});

type WageReview={journal:z.infer<typeof expenses>;pay:z.infer<typeof basePay>;zone:string};
const costHolds = {
  decisions:"Còn phiếu chưa xác nhận",
  adjustments:"Cần kiểm tra phiếu gốc và các điều chỉnh",
  overhead:"Cần tách mặt bằng và điện nước khỏi chi phí trực tiếp",
  hours:"Còn giờ chấm công cần đối chiếu",
  wages:"Chưa có lương dealer đủ căn cứ cho giải",
  partTime:"Kiểm tra phiếu bán thời gian trùng ca hoặc trùng kỳ lương",
  amounts:"Số tiền phân loại chưa khớp với lương hoặc điều chỉnh",
};
const costAmount=z.string().regex(/^(0|-?[1-9]\d*)$/).nullable();
const reviewedCosts=z.object({
  base:costAmount,partTime:costAmount,inside:costAmount,outside:costAmount,
  pending:micros,unpaid:micros,subtotal:costAmount,
  holds:z.array(z.enum(["decisions","adjustments","overhead","hours","wages","partTime","amounts"])),
}).strict();

const outsideCosts=z.array(z.object({
  category,amount:costAmount.unwrap(),receipts:z.array(z.string().uuid()).min(1),
}).strict());
const wageDecision = z.object({
  outsideGroups:outsideCosts.optional(),
  costs:reviewedCosts.optional(),
  basis:z.string().regex(/^[0-9a-f]{64}$/),journal:expenses,pay:basePay,
  decisions:z.array(z.object({
    expense:z.string().uuid(),version:z.number().int().positive().safe(),
    at:z.string().datetime({offset:true}),inSalary:z.boolean().nullable(),
  }).strict()),
}).strict();

// Validate the server's partition against the exact receipts being displayed.
function checkReviewedCosts({costs,journal,pay,decisions,outsideGroups}:z.infer<typeof wageDecision>){
  if(outsideGroups && costs?.subtotal==null)throw Error("unverified cost groups");
  if(!costs)return; // 098 still supports decisions after rolling back 099.
  const choices=new Map(decisions.map(d=>[d.expense,d.inSalary]));
  const paid=journal.rows.filter(r=>r.paid);
  const sum=(amounts:number[])=>amounts.length?amounts.reduce((n,value)=>n+BigInt(value),0n).toString():null;
  const assigned=pay.rows.flatMap(r=>r.items.filter(i=>i.tour===journal.tour));
  const pending=paid.filter(r=>choices.get(r.id)==null).length;
  if(costs.base!==sum(assigned.map(i=>i.amount))||costs.partTime!==sum(journal.ptReceipts.map(r=>r.amount))||
    costs.inside!==sum(paid.filter(r=>choices.get(r.id)===true).map(r=>r.amount))||
    costs.outside!==sum(paid.filter(r=>choices.get(r.id)===false).map(r=>r.amount))||
    costs.pending!==pending||costs.unpaid!==journal.rows.length-paid.length)throw Error("cost sources");
  if(costs.subtotal===null)return;
  if(outsideGroups){
    const remaining=new Map(paid.filter(row=>choices.get(row.id)===false).map(row=>[row.id,row]));
    const seen=new Set<ExpenseCategory>();
    for(const group of outsideGroups){
      if(seen.has(group.category))throw Error("repeated cost category");
      seen.add(group.category);
      let total=0n;
      for(const id of group.receipts){
        const row=remaining.get(id);
        if(!row || row.category!==group.category)throw Error("cost receipt");
        remaining.delete(id);
        total+=BigInt(row.amount);
      }
      if(total.toString()!==group.amount)throw Error("category subtotal");
    }
    if(remaining.size)throw Error("missing outside cost");
  }
  const wages=BigInt(costs.base??0)+BigInt(costs.partTime??0);
  const inside=BigInt(costs.inside??0),outside=BigInt(costs.outside??0);
  if(journal.paid===null||costs.holds.length||pending||pay.pending||journal.ptOverlaps?.length||journal.ptMonths?.length||
    (!assigned.length&&!journal.ptReceipts.length)||paid.some(r=>r.category==="rent"||r.category==="utilities")||
    [...correctionIssues(journal.rows).values()].some(Boolean)||inside<0n||inside>wages||outside<0n||
    BigInt(costs.subtotal)!==wages+outside)throw Error("cost subtotal");
}

function TourCostSummary({costs:c,groups,rows}: {
  costs:z.infer<typeof reviewedCosts>;groups?:z.infer<typeof outsideCosts>;rows:ExpenseRows;
}){
  const byId=new Map(rows.map(row=>[row.id,row]));
  const vnd=(n:string)=>BigInt(n).toLocaleString("vi-VN")+" ₫";
  return <section aria-label="Chi phí theo quyết định" className="space-y-1 border-y border-white/15 py-3">
    <p className="font-medium">Chi phí của giải trong ngày · Tạm tính</p>
    <p>Lương cơ bản đứng bàn · {c.base===null?"Chưa có phân bổ":vnd(c.base)}</p>
    <p>Phiếu bán thời gian · {c.partTime===null?"Chưa có phiếu đủ căn cứ":vnd(c.partTime)}</p>
    {c.inside!==null&&<p>Trong lương, không cộng lại · {vnd(c.inside)}</p>}
    {c.outside!==null&&<p>Đã xác nhận ngoài lương · {vnd(c.outside)}</p>}
    {groups && groups.length>0 && <section aria-label="Chứng từ ngoài lương" className="space-y-1">
      <p>Chi ngoài lương theo loại · Đã gồm trong tổng</p>
      {groups.map(group=><details key={group.category}>
        <summary className="cursor-pointer py-3">{EXPENSE_CATEGORY_LABELS[group.category]} · {group.receipts.length} chứng từ · {vnd(group.amount)}</summary>
        <ul className="space-y-2 [overflow-wrap:anywhere]">
          {group.receipts.map(id=>{
            const row=byId.get(id)!;
            return <li key={id}>
              <p>{row.amount.toLocaleString("vi-VN")} ₫ · {id}</p>
              {row.adjusts && <p>Điều chỉnh cho {row.adjusts}</p>}
            </li>;
          })}
        </ul>
      </details>)}
    </section>}
    {c.unpaid>0&&<p>Loại khỏi phép tính · {c.unpaid} phiếu chưa trả</p>}
    {c.pending>0&&<p className="text-amber-200">Còn {c.pending} phiếu đã trả cần quyết định</p>}
    {c.holds.filter(h=>h!=="decisions").map(h=><p key={h} className="text-amber-200">{costHolds[h]}</p>)}
    {c.subtotal!==null?<p className="font-semibold">Chi phí đã đối chiếu · {vnd(c.subtotal)}</p>:<p>Chưa đủ căn cứ cộng chi phí.</p>}
    <p>Chỉ gồm các nguồn trên. Giờ chờ giữ ở cấp ngày. Chưa tính biên đóng góp của toàn giải.</p>
  </section>;
}

function WageDecisionPanel({journal,pay,zone,onDenied}:WageReview & Pick<Scope,"onDenied">){
  const [state,setState]=useState<z.infer<typeof wageDecision>|"loading"|"failed"|"changed"|null>(null);
  const [choice,setChoice]=useState<{id:string;included:boolean}|null>(null);
  const busy=useRef(false);
  const paid=journal.rows.filter(row=>row.paid);
  const readOnly=paid.length===0;
  const ready=state && typeof state==="object" ? state : null;
  async function request(save:boolean){
    if(busy.current || (save && (!choice || !ready)))return;
    busy.current=true;
    const decision=save ? choice : null;
    const version=ready?.decisions.find(d=>d.expense===decision?.id)?.version??0;
    setState("loading");
    setChoice(null);
    try{
      const {supabase}=await import("@/integrations/supabase/client");
      const {data,error,status}=await supabase.rpc("assistant_wage_review" as never,{
        p_club:journal.club,p_day:journal.day,p_revision:journal.revision,p_tour:journal.tour,
        ...(decision?{p_expense:decision.id,p_in_salary:decision.included,p_expected:version,p_basis:ready?.basis}:{}),
      } as never);
      if(status===401 || status===403 || error?.code==="42501")return onDenied();
      if(status===409 || error?.code==="PT409")return setState("changed");
      if(error)throw error;
      const result=wageDecision.parse(data);
      // The journal can use the session time zone while the review uses UTC.
      // Keep PostgreSQL's sub-millisecond digits when comparing the two instants.
      const source=(row:WageReview["journal"]|WageReview["pay"])=>JSON.stringify({...row,asOf:undefined},(key,value)=>{
        if(key!=="at")return value;
        const instant=Date.parse(value);
        if(!Number.isFinite(instant))throw Error("timestamp");
        const fraction=/\.(\d+)/.exec(value)?.[1]??"";
        return [instant,fraction.padEnd(6,"0").slice(3)];
      });
      if(source(result.journal)!==source(journal) || source(result.pay)!==source(pay) ||
        (decision && ready?.basis!==result.basis))return setState("changed");
      const ids=new Set(paid.map(row=>row.id));
      if(new Set(result.decisions.map(d=>d.expense)).size!==result.decisions.length ||
        result.decisions.some(d=>!ids.has(d.expense)) ||
        (decision && !result.decisions.some(d=>d.expense===decision.id &&
          d.inSalary===decision.included && d.version===version+1)))throw Error("receipt");
      if(readOnly && !result.costs)throw Error("missing wage costs");
      checkReviewedCosts(result);
      setState(result);
    }catch{setState("failed");}
    finally{busy.current=false;}
  }
  if(readOnly)return <section aria-label="Chi phí lương của giải" className="space-y-2 border-t border-white/15 pt-3">
    <p>{journal.rows.length?"Chỉ có phiếu chi chưa trả.":"Chưa có chứng từ chi để đối chiếu với lương."}</p>
    {state==="changed"?<p role="alert">Nguồn đã thay đổi. Mở lại sổ chi rồi đối chiếu lương.</p>:<>
      <button type="button" className="py-3 underline" disabled={state==="loading"} onClick={()=>request(false)}>
        {state==="loading"?"Đang kiểm tra…":"Xem chi phí lương của giải"}
      </button>
      {state==="failed"&&<p role="alert">Chưa xác minh được chi phí lương.</p>}
    </>}
    {ready?.costs&&<TourCostSummary costs={ready.costs} groups={ready.outsideGroups} rows={paid}/>}
  </section>;
  return <section aria-label="Quyết định của chủ CLB" className="space-y-2 border-t border-white/15 pt-3">
    <p className="font-medium">Khoản chi nào đã nằm trong lương dealer?</p>
    <p>Chủ CLB xác nhận riêng từng phiếu đã trả, kể cả phiếu điều chỉnh. Quyết định chỉ dùng để đối chiếu, không thay đổi sổ chi hoặc lương.</p>
    {state==="changed"?<p role="alert">Nguồn hoặc quyết định đã thay đổi. Mở lại sổ chi rồi đối chiếu lương trước khi xác nhận.</p>:<>
      <button type="button" className="py-3 underline" disabled={state==="loading"} onClick={()=>request(false)}>
        {state==="loading"?"Đang kiểm tra…":state?"Đọc lại quyết định":"Xem quyết định của chủ CLB"}
      </button>
      {state==="failed"&&<p role="alert">Chưa xác minh được kết quả. Đọc lại quyết định trước khi thử lại.</p>}
    </>}
    {ready?.costs&&<TourCostSummary costs={ready.costs} groups={ready.outsideGroups} rows={paid}/>}
    {ready&&paid.map(row=>{
      const previous=ready.decisions.find(d=>d.expense===row.id);
      const label=(included:boolean)=>included?"Đã nằm trong lương":"Ngoài lương";
      return <div key={row.id} className="space-y-1 border-t border-white/10 py-2">
        <p>{EXPENSE_CATEGORY_LABELS[row.category]} · {row.amount.toLocaleString("vi-VN")} ₫ · <ClubTime at={row.at} zone={zone}/></p>
        <p>Phiếu {row.id}</p>
        {row.adjusts&&<p>Điều chỉnh cho {row.adjusts}</p>}
        <p>{!previous?"Chưa quyết định":previous.inSalary===null?"Cần xác nhận lại":label(previous.inSalary)}
          {previous&&<> · Lần {previous.version} · <ClubTime at={previous.at} zone={zone}/></>}</p>
        {choice?.id===row.id?<div>
          <p role="status">Xác nhận phiếu {row.amount.toLocaleString("vi-VN")} ₫ · {label(choice.included)}?</p>
          <button type="button" className="py-3 pr-4 font-semibold underline" onClick={()=>request(true)}>Xác nhận và lưu</button>
          <button type="button" className="py-3 underline" onClick={()=>setChoice(null)}>Quay lại</button>
        </div>:<div className="flex flex-wrap gap-x-4">
          {[true,false].map(included=><button type="button" className="py-3 underline" key={String(included)}
            disabled={!!choice || previous?.inSalary===included} onClick={()=>setChoice({id:row.id,included})}>{label(included)}</button>)}
        </div>}
      </div>;
    })}
  </section>;
}

function TourBaseReview({journal,pay,zone}:WageReview){
  const lines=pay.rows.flatMap(row=>{
    const items=row.items.filter(x=>x.tour===journal.tour);
    return items.length?[{payroll:row.payroll,items,amount:items.reduce((n,i)=>n+BigInt(i.amount),0n)}]:[];
  });
  const amounts=new Set(lines.map(x=>x.amount));
  const total=lines.reduce((n,x)=>n+x.amount,0n);
  const sessions=new Set(lines.flatMap(x=>x.items.map(i=>i.session)));
  const receipts=journal.ptReceipts.filter(r=>r.sessions.some(s=>sessions.has(s)));
  const issues=correctionIssues(journal.rows);
  const paid=journal.rows.filter(x=>x.paid&&x.category==="salary_topup");
  const batch=!pay.pending && total>0n && paid.length>0 && ![...issues.values()].some(Boolean) &&
    paid.reduce((n,x)=>n+BigInt(x.amount),0n)===total;
  const {adjustments,adjusted}=paidExpenseChains(journal.rows,issues);
  // A correction is not a payment. Compare the complete paid chain only.
  const matches=new Map<string,string>();
  const related=new Set<string>();
  for(const x of journal.rows){
    if(!x.paid || x.adjusts)continue;
    const net=adjustments.has(x.id)?adjusted.get(x.id):BigInt(x.amount);
    if(net===undefined || net<=0n)continue;
    if(amounts.has(net))matches.set(x.id,"Cùng số tiền với một dòng lương phân bổ.");
    else if(!pay.pending && net===total)matches.set(x.id,"Cùng số tiền với tổng phân bổ.");
    if(matches.has(x.id))for(const change of adjustments.get(x.id)??[])related.add(change.id);
  }
  const candidates=journal.rows.filter(x=>x.category==="salary_topup" || matches.has(x.id) || related.has(x.id));
  return <section aria-label="Lương cơ bản theo giải" className="space-y-2 break-words [overflow-wrap:anywhere]">
    <p>Lương tra lúc <ClubTime at={pay.asOf} zone={zone}/> · Sổ chi tra lúc <ClubTime at={journal.asOf} zone={zone}/> ({zone})</p>
    <p>Chỉ tính thời gian đứng bàn của giải trong ngày. Giờ chờ giữ ở cấp ngày. Cùng số tiền hoặc phiên bàn chưa chứng minh trùng khoản chi. Không tự cộng hoặc khấu trừ giữa các nguồn.</p>
    {pay.pending>0&&<p className="text-amber-200">{pay.pending} dòng lương trong ngày cần kiểm tra. Chưa tính tổng.</p>}
    {!lines.length?<p>Chưa có phân bổ đã xác minh cho giải này.</p>:<>
      {!pay.pending&&<p>Tổng phân bổ · {total.toLocaleString("vi-VN")} ₫</p>}
      <ul>{lines.map(x=><li key={x.payroll} className="py-2">
        <p>{x.amount.toLocaleString("vi-VN")} ₫ · Dòng lương {x.payroll}</p>
        {x.items.map(i=><p key={i.assignment}>Phân công {i.assignment} · Phiên {i.session} · {elapsed(i.us)} · {i.amount.toLocaleString("vi-VN")} ₫</p>)}
      </li>)}</ul>
      {batch&&<p className="text-amber-200">Tổng chi bổ sung đã trả bằng tổng phân bổ. Kiểm tra các chứng từ trước khi tính chi phí.</p>}
      {candidates.map(x=><div key={x.id} className="py-1">
        <p>{EXPENSE_CATEGORY_LABELS[x.category]} · {x.paid?"Đã trả":"Chưa trả"} · {x.amount.toLocaleString("vi-VN")} ₫ · {x.id}</p>
        {x.adjusts&&<p>Điều chỉnh cho {x.adjusts}</p>}
        {adjusted.has(x.id)&&<p>Sau điều chỉnh đã trả trong ngày · {adjusted.get(x.id)?.toLocaleString("vi-VN")} ₫</p>}
        {matches.has(x.id)&&<p>{matches.get(x.id)}</p>}
      </div>)}
      {receipts.map(x=><p key={x.id}>Phiếu bán thời gian cùng phiên · {x.id} · {x.amount.toLocaleString("vi-VN")} ₫</p>)}
    </>}
  </section>;
}

function DayBaseSummary({rows}:Pick<z.infer<typeof basePay>,"rows">){
  const tournament={label:"Bàn giải",amount:0n,us:0n};
  const other={label:"Bàn ngoài giải",amount:0n,us:0n};
  const idle={label:"Ngoài bàn, giữ ở cấp ngày",amount:0n,us:0n};
  let total=0n;
  for(const row of rows){
    total+=BigInt(row.dayAmount);
    idle.amount+=BigInt(row.unassigned);
    idle.us+=BigInt(row.unassignedUs);
    for(const item of row.items){
      const group=item.tour===null?other:tournament;
      group.amount+=BigInt(item.amount);
      group.us+=BigInt(item.us);
    }
  }
  return <div className="space-y-1">
    <p className="font-medium">Tổng lương cơ bản trong ngày · {total.toLocaleString("vi-VN")} ₫</p>
    {[tournament,other,idle].map(group=><p key={group.label}>
      {group.label} · {group.amount.toLocaleString("vi-VN")} ₫ · {elapsed(group.us)}
    </p>)}
  </div>;
}

export function DealerBasePay({journal,club,day,revision,zone,endExclusive,onDenied}:Pick<Scope,"club"|"day"|"revision"|"zone"|"endExclusive"|"onDenied">&{journal?:WageReview["journal"]}){
  const [result,setResult]=useState<z.infer<typeof basePay>|"loading"|"failed"|null>(null);
  async function read(){
    setResult("loading");
    try{
      const {supabase}=await import("@/integrations/supabase/client");
      const {data,status,error}=await supabase.rpc("assistant_day_base_pay" as never,{
        p_club:club,p_day:day,p_revision:revision,
      } as never);
      if(status===401||status===403||error?.code==="42501")return onDenied();
      if(error)throw error;
      const r=basePay.parse(data);
      if(r.club!==club||r.day!==day||r.revision!==revision||!(Date.parse(r.asOf)>=Date.parse(endExclusive)))throw Error("scope");
      setResult(r);
    }catch{setResult("failed");}
  }
  const vnd=(n:number)=>n.toLocaleString("vi-VN")+" ₫";
  return <section aria-label={journal?"Đối chiếu phân bổ và sổ chi":"Lương cơ bản dealer"} className="space-y-2 text-sm [overflow-wrap:anywhere]">
    <button type="button" className="py-3 underline" onClick={read} disabled={result==="loading"}>
      {result==="loading"?"Đang đối chiếu…":journal?"Đối chiếu lương cơ bản của giải":"Xem phân bổ lương cơ bản dealer"}
    </button>
    {result==="failed"&&<p role="alert">Chưa xác minh được phân bổ lương.</p>}
    {result&&typeof result==="object"&&(journal?<>
      <TourBaseReview pay={result} journal={journal} zone={zone}/>
      {import.meta.env.VITE_ASSISTANT_WAGE_REVIEW==="true" &&
        <WageDecisionPanel pay={result} journal={journal} zone={zone} onDenied={onDenied}/>}
    </>:<>
      <p>Ngày {day} · Tra cứu lúc <ClubTime at={result.asOf} zone={zone}/> ({zone})</p>
      <p>Phân bổ tạm tính từ lương cơ bản đã lưu theo giờ chấm công trong kỳ. Giờ chờ và thời gian ngoài bàn giữ ở cấp ngày. Chưa gồm tăng ca, điều chỉnh hoặc phiếu bán thời gian.</p>
      {result.pending>0&&<p className="text-amber-200">{result.pending} dòng lương cần đối chiếu thêm.</p>}
      {!result.pending&&result.rows.length>0&&<DayBaseSummary rows={result.rows}/>}
      {!result.rows.length&&<p>Chưa có dòng lương đủ căn cứ cho ngày này.</p>}
      {result.rows.map(x=><details key={x.payroll} className="border-t border-white/10">
        <summary className="py-3 cursor-pointer">Trong ngày · {vnd(x.dayAmount)}</summary>
        <p>Giữ ở cấp ngày · {vnd(x.unassigned)}</p>
        <p>Ngoài bàn · {elapsed(x.unassignedUs)} trên {elapsed(x.dayUs)} chấm công trong ngày</p>
        <p>Kỳ {x.from} – {x.to} · {vnd(x.base)} · {elapsed(x.periodUs)}</p>
        <p>Mã kỳ · {x.period}</p><p>Dòng lương · {x.payroll}</p>
        <ul className="max-h-80 overflow-auto">{x.items.map(i=><li className="py-2" key={i.assignment}>
          <p>{vnd(i.amount)} · {elapsed(i.us)}</p>
          <p>{i.tour?"Giải · "+i.tour:"Bàn ngoài giải"}</p>
          <p>Phiên · {i.session}</p><p>Phân công · {i.assignment}</p>
        </li>)}</ul>
      </details>)}
    </>)}
  </section>;
}
