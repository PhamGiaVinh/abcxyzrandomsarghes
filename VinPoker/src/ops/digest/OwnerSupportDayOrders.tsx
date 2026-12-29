import { z } from "zod";

const ids = z.array(z.string().uuid());
const stamp = z.string().datetime({ offset: true });
const events = z.array(z.string().regex(/^[1-9][0-9]{0,15}:[0-9]{1,16}$/));
export const feedbackSchema = z.object({
    resolved: events,
    unresolved: events,
    ratings: z.record(events.element, z.number().int().min(1).max(5)),
    csat: z.number().min(1).max(5).nullable(),
  }).refine((f) => {
    const votes = [...f.resolved, ...f.unresolved],
      stars = Object.values(f.ratings);
    if (new Set(votes).size !== votes.length) return false;
    if (!stars.length) return f.csat === null;
    return f.csat !== null &&
      Math.round(100 * stars.reduce((a, b) => a + b, 0) / stars.length) /
            100 === f.csat;
  });

export function CustomerRatings({ feedback }: { feedback?: z.infer<typeof feedbackSchema> }) {
  if (!feedback) return <p>Chưa có dữ liệu phản hồi.</p>;
  if (feedback.csat === null) return <p>Chưa có điểm hài lòng</p>;
  const ratings = Object.entries(feedback.ratings);
  const resolved = new Set(feedback.resolved);
  const unresolved = new Set(feedback.unresolved);
  return <section aria-label="Điểm hài lòng của khách" className="space-y-1">
    <p>CSAT {feedback.csat.toLocaleString("vi-VN")}/5 · {ratings.length} lượt chấm</p>
    <p className="text-sm">Theo ngày khách chấm sao. Trạng thái giải quyết lấy từ phản hồi riêng trong ngày.</p>
    {[1, 2, 3, 4, 5].map(stars => {
      const group = ratings.filter(([, value]) => value === stars);
      if (!group.length) return null;
      return <details key={stars}>
        <summary className="cursor-pointer py-3">{stars} sao · {group.length} lượt</summary>
        <ul className="max-h-44 overflow-auto break-all text-sm">
          {group.map(([id]) => <li key={id}>{id} · {resolved.has(id) ? "Đã giải quyết"
            : unresolved.has(id) ? "Chưa giải quyết" : "Chưa xác nhận"}</li>)}
        </ul>
      </details>;
    })}
  </section>;
}

const regLabels = {
  players: "Người chơi riêng biệt",
  created: "Lượt đăng ký đã tạo",
  bot: "Lượt do bot tạo",
  reentries: "Lượt đăng ký lại",
  paid: "Lượt thu đủ trước hoàn tiền",
  movements: "Chứng từ thu",
};
const regKeys = Object.keys(regLabels) as Array<keyof typeof regLabels>;
export const registrationSchema = z.object({
  players: ids,
  created: ids,
  bot: ids,
  botTours: z.unknown().optional(),
  seatCheck: z.unknown().optional(),
  reentries: ids,
  paid: ids,
  movements: ids,
}).refine((r) => {
  const cohort = new Set(r.created);
  return regKeys.every((k) =>
    new Set(r[k]).size === r[k].length &&
    (k === "movements" || r[k].every((id) => cohort.has(id)))
  );
});
export function RegistrationSources({value}:{value:z.infer<typeof registrationSchema>}) {
  return <>{regKeys.map(key => <details key={key} className="border-t border-white/10">
    <summary className="cursor-pointer py-3">
      <strong className="float-right pl-2 tabular-nums">{value[key].length}</strong>
      <span>{regLabels[key]}</span>
    </summary>
    <ul className="max-h-44 overflow-auto break-all text-xs">
      {value[key].map(ref => <li className="py-1 font-mono" key={ref}>{ref}</li>)}
    </ul>
  </details>)}</>;
}
const seatLabels = {
  waiting: "Đã thu đủ, đang chờ ghế",
  review: "Cần kiểm tra ghế hoặc thanh toán",
  seated: "Có ghế đã xác minh",
  refunded: "Đã hoàn tiền",
  closed: "Lượt chơi đã kết thúc, giải đã đóng hoặc đăng ký đã hủy",
};
function SeatHistory({ history, paid, asOf }: { history: unknown; paid: string[]; asOf: string }) {
  const parsed = z.record(ids.element, z.object({
    assignment: ids.element, receipt: ids.element, at: stamp,
  })).safeParse(history);
  const unavailable = <p>Chưa có dữ liệu lịch sử xếp ghế.</p>;
  if (!parsed.success) return unavailable;
  const rows = Object.entries(parsed.data);
  const cohort = new Set(paid);
  if (rows.some(([id, proof]) => !cohort.has(id) || Date.parse(proof.at) > Date.parse(asOf)) ||
      new Set(rows.map(([, proof]) => proof.assignment)).size !== rows.length ||
      new Set(rows.map(([, proof]) => proof.receipt)).size !== rows.length) return unavailable;
  return <details className="border-t border-white/10">
    <summary className="cursor-pointer py-3">Có chứng từ từng xếp ghế · {rows.length}/{paid.length} lượt thu đủ</summary>
    <p className="text-sm">Mỗi lượt chỉ tính một lần, kể cả khi chuyển bàn. Lịch sử có thể trùng với nhóm có ghế hiện tại và không xác nhận khách đã đến chơi.</p>
    {rows.length < paid.length && <p>Còn {paid.length - rows.length} lượt chưa xác minh được lịch sử xếp ghế.</p>}
    <ul className="max-h-44 overflow-auto break-all text-xs">
      {rows.map(([id, proof]) => <li key={id} className="py-2">
        Đăng ký {id} · Lần xếp ghế {proof.assignment} · Biên nhận {proof.receipt}
      </li>)}
    </ul>
  </details>;
}
const seatCheckSchema = z.object({
  asOf: stamp, botPaid: ids, history: z.unknown().optional(),
  states: z.record(ids.element, z.enum(["waiting", "review", "seated", "refunded", "closed"])),
});

export function PaidSeats({ registrations, zone }: { registrations: z.infer<typeof registrationSchema>; zone: string }) {
  const parsed = seatCheckSchema.safeParse(registrations.seatCheck);
  const unavailable = <p>Chưa có dữ liệu đối chiếu ghế cho nhóm thu đủ.</p>;
  if (!parsed.success) return unavailable;
  const { states, botPaid, asOf } = parsed.data;
  const bot = new Set(registrations.bot);
  const expected = new Set(registrations.paid.filter(id => bot.has(id)));
  if (Object.keys(states).length !== registrations.paid.length ||
      registrations.paid.some(id => !states[id]) ||
      botPaid.some(id => !expected.delete(id)) || expected.size) return unavailable;
  let checked;
  try {
    checked = new Intl.DateTimeFormat("vi-VN", {
      dateStyle: "short", timeStyle: "short", timeZone: zone,
    }).format(new Date(asOf));
  } catch { return unavailable; }
  return <section className="space-y-1">
    <h4 className="font-semibold">Đối chiếu ghế của các lượt thu đủ trước 06:00</h4>
    <p>Kiểm tra lúc {checked} ({zone}). Số qua bot đã nằm trong tổng số lượt thu đủ.</p>
    {registrations.paid.length > 0 && <SeatHistory history={parsed.data.history} paid={registrations.paid} asOf={asOf} />}
    {(["botPaid", ...Object.keys(seatLabels)] as Array<"botPaid" | keyof typeof seatLabels>).map(key => {
      const rows = key === "botPaid" ? botPaid : registrations.paid.filter(id => states[id] === key);
      const title = key === "botPaid" ? "Thu đủ qua bot" : seatLabels[key];
      return <details key={key} className="border-t border-white/10">
        <summary className="cursor-pointer py-2">{title} · {rows.length}</summary>
        <ul className="max-h-44 overflow-auto break-all text-xs">
          {rows.map(id => <li key={id} className="py-1">{id}{bot.has(id) && " · Qua bot"}</li>)}
        </ul>
      </details>;
    })}
  </section>;
}
export const bookings = z.object({
  rooms: z.record(ids.element, z.number().int().min(1).max(32)),
  rides: ids,
  review: ids,
  journeys: z.record(ids.element, ids.element),
  reviewEvidence: z.record(ids.element,z.object({
    kind: z.enum(["room","ride"]), tickets: z.record(ids.element,z.enum(["open","closed"])),
  })).optional(),
}).refine((b) => {
  const orders = [...Object.keys(b.rooms), ...b.rides, ...b.review];
  return orders.length === new Set(orders).size &&
    orders.length === Object.keys(b.journeys).length &&
    orders.every((id) => Boolean(b.journeys[id]));
});

function BookingReviewEvidence({ evidence }: { evidence: z.infer<typeof bookings>["reviewEvidence"][string] }) {
  const tickets = Object.entries(evidence.tickets);
  return <div className="mt-1 break-words">
    <p>{evidence.kind === "ride" ? "Xe" : "Phòng"} chưa được xác nhận khi đặt.</p>
    {tickets.length === 0 && <p>Chưa ghi nhận phiếu hỗ trợ hành trình khi chốt ngày.</p>}
    {tickets.map(([ticket,state]) => <p className="break-all" key={ticket}>
      Phiếu hỗ trợ hành trình · {state === "closed" ? "Đã đóng" : "Đang mở"} · {ticket}
    </p>)}
  </div>;
}
function JourneySupportSummary({ value }: { value: z.infer<typeof bookings> }) {
  if (!value.reviewEvidence || !value.review.length) return null;
  const groups = new Map<string, string>();
  for (const order of value.review) {
    const journey = value.journeys[order];
    const evidence = value.reviewEvidence[order];
    const states = evidence && Object.values(evidence.tickets);
    const label = !states ? "Thiếu dữ liệu" : states.includes("open") ? "Còn phiếu mở"
      : states.length ? "Đã đóng hết phiếu" : "Chưa có phiếu";
    groups.set(journey, groups.has(journey) && groups.get(journey) !== label ? "Thiếu dữ liệu" : label);
  }
  const labels = [...groups.values()];
  return <div className="my-3 rounded-lg border border-white/10 p-3 text-sm">
    <p className="font-semibold">{groups.size} hành trình có đơn cần kiểm tra</p>
    <div className="my-2 grid gap-1 sm:grid-cols-2">
      {["Còn phiếu mở", "Chưa có phiếu", "Đã đóng hết phiếu", "Thiếu dữ liệu"].map(label =>
        <p key={label}>{label} · {labels.filter(item => item === label).length}</p>)}
    </div>
    <p className="text-xs">Tính đến cuối ngày vận hành. Đóng phiếu hỗ trợ không xác nhận đặt phòng hoặc xe.</p>
  </div>;
}
export function BookingSummary({ value }: { value: z.infer<typeof bookings> }) {
  const rooms = Object.keys(value.rooms);
  const nights = Object.values(value.rooms).reduce((sum, n) => sum + n, 0);
  return <>
    <p className="text-sm text-emerald-100/80">
      {nights} đêm phòng đã đặt. Tính theo ngày bot xử lý xác nhận, chưa đối soát thanh toán.
    </p>
    <JourneySupportSummary value={value} />
    {([["Đơn phòng đã đặt", rooms], ["Chuyến xe đã đặt", value.rides],
      ["Đơn cần kiểm tra khi xác nhận", value.review]] as const).map(([label, orders]) => (
      <details key={label} className="border-t border-white/10">
        <summary className="cursor-pointer py-3">
          <strong className="float-right pl-2 tabular-nums">{orders.length}</strong>
          {label}
        </summary>
        <ul className="max-h-44 overflow-auto break-all text-xs">
          {orders.map((id) => <li key={id} className="py-1">
            Đơn {id} {value.rooms[id] && ("· " + value.rooms[id] + " đêm")}
            <br />Hành trình {value.journeys[id]}
            {value.review.includes(id) && value.reviewEvidence?.[id] &&
              <BookingReviewEvidence evidence={value.reviewEvidence[id]} />}
          </li>)}
        </ul>
      </details>
    ))}
  </>;
}
const foodLabels = {
  created: "Đơn F&B do bot tạo",
  paid: "Đã thu tiền",
  shipped: "Đã giao món",
  cancelled: "Đã hủy đơn",
};
const foodKeys = Object.keys(foodLabels) as Array<keyof typeof foodLabels>;
export const foodSchema = z.object({
  created: ids, paid: ids, shipped: ids, cancelled: ids,
}).refine((food) => {
  const cohort = new Set(food.created);
  return foodKeys.every((key) => new Set(food[key]).size === food[key].length &&
    food[key].every((id) => cohort.has(id)));
});
export function FoodSummary({ food }: { food: z.infer<typeof foodSchema> }) {
  const finished = new Set([...food.shipped, ...food.cancelled]);
  const paid = new Set(food.paid);
  const open = food.created.filter(id => !finished.has(id));
  const rows = [
    { label: "Chưa giao và chưa hủy lúc 06:00", orders: open },
    { label: "Trong đó đã thu tiền", orders: open.filter(id => paid.has(id)) },
    ...foodKeys.map(key => ({ label: foodLabels[key], orders: food[key] })),
  ];
  return <>
    <p className="text-sm text-emerald-100/80">
      Chỉ tính đơn bot tạo trong ngày và các mốc trước 06:00 hôm sau.
      Một đơn có thể đã thu tiền rồi hủy. Không cộng các mốc.
    </p>
    {rows.map(({ label, orders }) => (
      <details key={label} className="border-t border-white/10">
        <summary className="cursor-pointer py-3">
          <strong className="float-right pl-2 tabular-nums">{orders.length}</strong>
          {label}
        </summary>
        <ul className="max-h-44 overflow-auto break-all text-xs">
          {orders.map((id) => <li key={id} className="py-1 font-mono">{id}</li>)}
        </ul>
      </details>
    ))}
  </>;
}
