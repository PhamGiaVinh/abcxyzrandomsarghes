import { useState } from "react";
import { z } from "zod";

const slot = z.object({
  id: z.string().uuid(),
  club_id: z.string(),
  resource: z.string().uuid(),
  kind: z.enum(["room", "ride"]),
  label: z.string().min(1).max(120),
  starts_at: z.string().datetime({ offset: true }),
  reserved: z.number().int().nonnegative(),
  capacity: z.number().int().nonnegative(),
  price: z.number().int().nonnegative(),
  revision: z.number().int().positive(),
}).refine((s) => s.capacity >= s.reserved);
type Slot = z.infer<typeof slot>;
type Draft = Omit<Slot, "id">;
const field =
  "block w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-2 text-white";
const action =
  "rounded-lg border border-white/20 px-3 py-2 text-sm disabled:opacity-50";
const primary =
  "rounded-lg bg-emerald-300 px-4 py-2 font-semibold text-black disabled:opacity-50";
const display = (s: string) =>
  new Date(s).toISOString().slice(0, 16).replace("T", " ") + " UTC";
const price = (n: number) => n.toLocaleString("vi-VN") + " ₫";
const week = 7 * 86400000;
export default function Inventory({ club }: { club: string }) {
  return <Panel key={club} club={club} />;
}
function Panel({ club }: { club: string }) {
  const [day, setDay] = useState(new Date().toISOString().slice(0, 10));
  const [rows, setRows] = useState<Slot[]>();
  const [draft, setDraft] = useState<Draft>();
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  function edit(item?: Draft) {
    setNotice("");
    setPreview(false);
    setDraft(item);
  }
  async function load() {
    setRows(undefined);
    edit();
    setBusy(true);
    try {
      const from = Date.parse(day + "T00:00:00Z");
      const { supabase } = await import("@/integrations/supabase/client");
      const result = await supabase.rpc(
        "assistant_inventory_list" as never,
        {
          p_club: club,
          p_from: new Date(from).toISOString(),
          p_until: new Date(from + week).toISOString(),
        } as never,
      );
      const items = slot.array().parse(result.data);
      if (
        result.error ||
        items.some((s) =>
          s.club_id !== club || Date.parse(s.starts_at) < from ||
          Date.parse(s.starts_at) >= from + week
        )
      ) throw Error();
      setRows(items);
    } catch {
      setNotice("Không tải được lịch. Kiểm tra quyền chủ CLB và thử lại.");
    } finally {
      setBusy(false);
    }
  }
  async function save(d: Draft) {
    setBusy(true);
    setNotice("");
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const result = await supabase.rpc("assistant_inventory_save" as never, {
        p_club: club,
        p_resource: d.resource,
        p_label: d.label.trim(),
        p_kind: d.kind,
        p_start: d.starts_at,
        p_capacity: d.capacity,
        p_price: d.price,
        p_revision: d.revision,
      } as never);
      if (result.error?.code === "40001") {
        setRows(undefined);
        edit();
        setNotice("Dữ liệu đã thay đổi. Tải lại lịch trước khi sửa.");
        return;
      }
      const saved = slot.parse(result.data);
      if (
        result.error || saved.club_id !== club ||
        saved.resource !== d.resource ||
        Date.parse(saved.starts_at) !== Date.parse(d.starts_at) ||
        saved.capacity !== d.capacity || saved.price !== d.price
      ) throw Error();
      setRows(undefined);
      setDay(new Date(saved.starts_at).toISOString().slice(0, 10));
      edit();
      setNotice(
        "Đã lưu " + saved.label + " · " + display(saved.starts_at) +
          ". Chọn Xem 7 ngày để cập nhật lịch.",
      );
    } catch {
      setNotice(
        "Chưa xác minh được kết quả. Kiểm tra lịch trước khi tạo thêm chỗ.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-3 border-t border-white/15 pt-4">
      <h3 className="font-semibold">Phòng và xe dành cho khách đặt qua bot</h3>
      {!draft && !busy && <CancellationQueue club={club} refresh={()=>setRows(undefined)} />}
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        {!draft && (
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-0">
              Từ ngày (UTC)<input
                className={field}
                type="date"
                value={day}
                onChange={(e) => {
                  setRows(undefined);
                  setDay(e.target.value);
                  setNotice("");
                }}
              />
            </label>
            <button
              type="button"
              className={action}
              disabled={!day}
              onClick={load}
            >
              Xem 7 ngày
            </button>
            {rows && (
              <button
                type="button"
                className={primary}
                onClick={() =>
                  edit({
                    club_id: club,
                    resource: crypto.randomUUID(),
                    kind: "room",
                    label: "",
                    starts_at: "",
                    capacity: 1,
                    reserved: 0,
                    price: 0,
                    revision: 0,
                  })}
              >
                Thêm dịch vụ
              </button>
            )}
          </div>
        )}
        {!draft && rows?.length === 0 && (
          <p>Chưa có phòng hoặc xe trong 7 ngày này.</p>
        )}
        {!draft &&
          rows?.map((s) => (
            <article
              key={s.id}
              className="space-y-2 rounded-xl border border-white/10 p-3"
            >
              <div className="flex flex-wrap justify-between gap-1">
                <strong className="break-all">{s.label}</strong>
                <span>{price(s.price)}</span>
              </div>
              <p>
                {s.kind === "room" ? "Phòng" : "Xe"} · {display(s.starts_at)}
              </p>
              <p>
                Đã đặt {s.reserved}/{s.capacity} · Còn {s.capacity - s.reserved}
              </p>
              {s.kind === "ride" && s.reserved > 0 && <Arrivals item={s} />}
              {s.reserved > 0 && Date.parse(s.starts_at) <= Date.now() && <Usage item={s} />}
              {s.kind === "room" && s.reserved > 0 && Date.parse(s.starts_at) <= Date.now() && <RoomNight item={s} />}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={action}
                  disabled={Date.parse(s.starts_at) <= Date.now()}
                  onClick={() => edit(s)}
                >
                  Chỉnh sửa
                </button>
                {s.kind === "room" && (
                  <button
                    type="button"
                    className={action}
                    onClick={() =>
                      edit({
                        ...s,
                        revision: 0,
                        reserved: 0,
                        starts_at: new Date(Date.parse(s.starts_at) + 86400000)
                          .toISOString(),
                      })}
                  >
                    Thêm đêm kế tiếp
                  </button>
                )}
              </div>
            </article>
          ))}
        {draft && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (
                !draft.label.trim() || !draft.starts_at ||
                Date.parse(draft.starts_at) <= Date.now()
              ) {
                setNotice("Nhập tên và chọn thời gian trong tương lai.");
                return;
              }
              if (preview) void save(draft);
              else {
                setNotice("");
                setPreview(true);
              }
            }}
          >
            {preview
              ? (
                <div className="space-y-2 break-words">
                  <p>
                    {draft.kind === "room" ? "Phòng" : "Xe"} · {draft.label}
                  </p>
                  <p>{display(draft.starts_at)}</p>
                  <p>
                    {price(draft.price)} · Đã đặt{" "}
                    {draft.reserved}/{draft.capacity}
                  </p>
                  <p>Giá và sức chứa mới áp dụng cho các lượt đặt tiếp theo.</p>
                </div>
              )
              : (
                <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                  <label>
                    Loại dịch vụ<select
                      className={field}
                      disabled={"id" in draft}
                      value={draft.kind}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          kind: e.target.value as Slot["kind"],
                        })}
                    >
                      <option value="room">Phòng</option>
                      <option value="ride">Xe</option>
                    </select>
                  </label>
                  <label>
                    Tên dịch vụ<input
                      className={field}
                      required
                      maxLength={120}
                      disabled={"id" in draft}
                      value={draft.label}
                      onChange={(e) =>
                        setDraft({ ...draft, label: e.target.value })}
                    />
                  </label>
                  <label className="min-w-0">
                    Bắt đầu (UTC)<input
                      className={field}
                      required
                      disabled={draft.revision > 0}
                      type="datetime-local"
                      value={draft.starts_at
                        ? new Date(draft.starts_at).toISOString().slice(0, 16)
                        : ""}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          starts_at: e.target.value ? e.target.value + "Z" : "",
                        })}
                    />
                  </label>
                  {(["capacity", "price"] as const).map((k) => (
                    <label key={k}>
                      {k === "capacity" ? "Sức chứa" : "Giá (VND)"}
                      <input
                        className={field}
                        type="number"
                        required
                        min={k === "capacity" ? draft.reserved : 0}
                        max={k === "capacity" ? 2147483647 : 1e12}
                        value={Number.isNaN(draft[k]) ? "" : draft[k]}
                        onChange={(e) =>
                          setDraft({ ...draft, [k]: e.target.valueAsNumber })}
                      />
                    </label>
                  ))}
                </div>
              )}
            <div className="flex flex-wrap gap-2">
              <button className={primary} type="submit">
                {preview ? "Xác nhận lưu" : "Xem lại"}
              </button>
              <button
                type="button"
                className={action}
                onClick={() => preview ? setPreview(false) : edit()}
              >
                {preview ? "Quay lại" : "Hủy"}
              </button>
            </div>
          </form>
        )}
      </fieldset>
      <p role="status">{busy ? "Đang xử lý…" : notice}</p>
    </section>
  );
}

const arrival = z.object({
  club_id: z.string(),
  slot: z.string().uuid(),
  ride: z.string().uuid(),
  flight: z.string().min(3).max(7),
  eta: z.string().datetime({ offset: true }),
  pickup: z.string().datetime({ offset: true }),
  confirmed_at: z.string().datetime({ offset: true }),
  source: z.literal("player"),
  needs_review: z.boolean(),
});

const manifest = z.object({
  club: z.string(),
  slot: z.string().uuid(),
  pickup: z.string().datetime({ offset: true }),
  reserved: z.number().int().nonnegative(),
  orders: z.array(z.object({
    ride: z.string().uuid(),
    pending: z.boolean(),
    arrival: arrival.nullable(),
  })),
});

function Arrivals({ item }: { item: Slot }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [items, setItems] = useState<z.infer<typeof manifest>["orders"]>();
  async function load() {
    setBusy(true);
    setFailed(false);
    setItems(undefined);
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const result = await supabase.rpc("assistant_ride_manifest" as never, {
        p_club: item.club_id,
        p_slot: item.id,
      } as never);
      const data = manifest.parse(result.data);
      if (result.error || data.club !== item.club_id || data.slot !== item.id ||
        Date.parse(data.pickup) !== Date.parse(item.starts_at) ||
        data.orders.length !== data.reserved ||
        new Set(data.orders.map((o) => o.ride)).size !== data.reserved ||
        data.orders.some(({ ride, arrival: r }) => r && (
          r.ride !== ride || r.club_id !== item.club_id || r.slot !== item.id ||
          Date.parse(r.pickup) !== Date.parse(item.starts_at)
        ))) throw Error();
      setItems(data.orders);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2">
      <button type="button" className={action} disabled={busy} onClick={load}>
        {busy ? "Đang tải…" : items ? "Cập nhật danh sách xe" : "Xem đơn xe và chuyến bay"}
      </button>
      {failed && <p role="alert">Không tải được danh sách xe. Hãy tải lại lịch.</p>}
      {items && <p>{items.length} đơn giữ chỗ · {items.filter((o) => o.arrival).length} có giờ đến</p>}
      {items && items.length !== item.reserved && <p role="status">Số chỗ đã thay đổi. Hãy tải lại lịch.</p>}
      {items?.map(({ ride, pending, arrival: r }) => (
        <article key={ride} className="border-t border-white/10 pt-2 text-sm">
          <p className="break-all font-mono text-xs">Đơn xe {ride}</p>
          {pending && <p className="text-amber-300">Chờ duyệt hủy · vẫn giữ chỗ</p>}
          {r ? <>
            <p><strong>{r.flight}</strong> · Dự kiến đến {display(r.eta)}</p>
            <p>Khách cập nhật lúc {display(r.confirmed_at)}</p>
            {r.needs_review && (
              <p className="font-semibold text-amber-300">
                Giờ đến trùng hoặc sau giờ xe chạy. Cần liên hệ khách.
              </p>
            )}
          </> : <p>Chưa có giờ đến.</p>}
        </article>
      ))}
    </div>
  );
}

const cancellation = z.object({
  id: z.string().uuid(),
  journey: z.string().uuid(),
  club: z.string(),
  requested: z.string().datetime({ offset: true }),
  kind: z.enum(["room", "ride"]),
  label: z.string().min(1).max(120),
  start: z.number().positive(),
  units: z.number().int().positive(),
  price: z.number().int().nonnegative(),
});
type Cancellation = z.infer<typeof cancellation>;

function CancellationQueue({ club, refresh }: { club: string; refresh: () => void }) {
  const [queue, setQueue] = useState<Cancellation[]>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [choice, setChoice] = useState<{id:string; approve:boolean}>();
  const [ref, setRef] = useState("");
  const [checked, setChecked] = useState(false);
  function choose(id: string, approve: boolean) {
    setChoice({id,approve});
    setChecked(false);
    setRef("");
    setNotice("");
  }
  async function loadQueue() {
    setChoice(undefined);
    setQueue(undefined);
    setBusy(true);
    setNotice("");
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const r = await supabase.rpc("assistant_service_cancel_queue" as never, { p_club: club } as never);
      const rows = cancellation.array().parse(r.data);
      if (r.error || rows.some(x=>x.club!==club || !Number.isFinite(new Date(x.start*1000).getTime()))) throw Error();
      setQueue(rows);
    } catch {
      setNotice("Không tải được yêu cầu hủy.");
    } finally {
      setBusy(false);
    }
  }
  const ready = checked && /^[A-Za-z0-9][A-Za-z0-9._/-]{2,79}$/.test(ref);
  async function decide() {
    if (!choice || busy || (choice.approve && !ready)) return;
    setBusy(true);
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const r = await supabase.rpc("assistant_service_cancel_decide" as never, {
        p_club: club, p_order: choice.id, p_approve: choice.approve,
        p_clearance_ref: choice.approve ? ref : null,
      } as never);
      if (r.error || r.data !== (choice.approve ? "CANCELLED" : "DECLINED")) throw Error();
      setQueue(queue?.filter(x=>x.id!==choice.id));
      setNotice(choice.approve ? "Đã hủy và trả chỗ vào tồn. Không phát sinh hoàn tiền." : "Đã từ chối hủy. Đơn vẫn còn hiệu lực.");
    } catch {
      setQueue(undefined);
      setNotice("Chưa xác minh được kết quả. Tải lại yêu cầu và kiểm tra tồn trước khi xử lý tiếp.");
    } finally {
      setChoice(undefined);
      setBusy(false);
      refresh();
    }
  }
  return <fieldset disabled={busy} className="space-y-3">
    <button type="button" className={action} onClick={loadQueue}>Xem yêu cầu hủy phòng và xe</button>
    {notice && <p role="status">{notice}</p>}
    {queue?.length===0 && <p>Không có yêu cầu chờ duyệt.</p>}
    {queue?.map(x=><article key={x.id} className="space-y-2 rounded-xl border border-white/10 p-3">
      <strong>{x.label} · {x.units} {x.kind==="room"?"đêm":"chuyến"} · {price(x.price)}</strong>
      <p>Bắt đầu {display(new Date(x.start*1000).toISOString())}</p>
      <p>Khách yêu cầu lúc {display(x.requested)}</p>
      <p className="break-all text-xs">Đơn {x.id} · Hành trình {x.journey}</p>
      {choice?.id!==x.id ? <div className="flex flex-wrap gap-2">
        <button type="button" className={action} onClick={()=>choose(x.id,true)}>Kiểm tra điều kiện hủy</button>
        <button type="button" className={action} onClick={()=>choose(x.id,false)}>Từ chối</button>
      </div> : <>
        {choice.approve ? <>
          <p>Chỉ hủy toàn bộ đơn này. Nếu có tiền cọc, khoản phải thu, phí hủy hoặc cần hoàn tiền, chuyển thu ngân kiểm tra.</p>
          <label className="block">Mã đối soát
            <input className={field} value={ref} maxLength={80} onChange={e=>setRef(e.target.value)} />
          </label>
          <label className="block"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/> Tôi đã kiểm tra chính sách cho phép hủy và đơn không có nghĩa vụ tài chính.</label>
        </> : <p>Giữ nguyên đơn và từ chối yêu cầu của khách?</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={action} disabled={choice.approve&&!ready} onClick={decide}>{choice.approve?"Xác nhận hủy đơn":"Xác nhận từ chối"}</button>
          <button type="button" className={action} onClick={()=>setChoice(undefined)}>Quay lại</button>
        </div>
      </>}
    </article>)}
  </fieldset>;
}

const usageRow = z.object({
  club: z.string(), slot: z.string().uuid(), order: z.string().uuid(),
  kind: z.enum(["room", "ride"]), start: z.string().datetime({ offset: true }),
  used: z.string().datetime({ offset: true }).nullable(),
  receipt: z.string().regex(/^[A-Z0-9][A-Z0-9._/-]{2,79}$/).nullable(),
}).refine((r) => (r.used === null) === (r.receipt === null));
type UsageRow = z.infer<typeof usageRow>;

function Usage({ item }: { item: Slot }) {
  const [rows, setRows] = useState<UsageRow[]>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const label = item.kind === "room" ? "nhận phòng" : "lên xe";
  function matches(row: UsageRow) {
    return row.club === item.club_id && row.slot === item.id && row.kind === item.kind &&
      Date.parse(row.start) === Date.parse(item.starts_at);
  }
  async function request(order?: string, form?: FormData) {
    if (busy) return;
    const scope = { p_club: item.club_id, p_slot: item.id };
    const receipt = String(form?.get("receipt") ?? "").trim().toUpperCase();
    const time = Date.parse(String(form?.get("used") ?? "") + "Z");
    if (order) {
      if (!Number.isFinite(time) || time < Date.parse(item.starts_at) || time > Date.now() ||
        !/^[A-Z0-9][A-Z0-9._/-]{2,79}$/.test(receipt)) {
        setMessage("Kiểm tra giờ sử dụng và mã chứng từ.");
        return;
      }
      if (!window.confirm("Xác nhận khách đã " + label + " cho đơn " + order + " lúc " +
        display(new Date(time).toISOString()) + " theo chứng từ " + receipt + "? Không thể ghi đè.")) return;
    }
    setBusy(true);
    setMessage("");
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      if (order) {
        const result = await supabase.rpc("assistant_verify_usage" as never, {
          ...scope, p_order: order, p_receipt: receipt, p_used: new Date(time).toISOString(),
        } as never);
        const saved = usageRow.parse(result.data);
        if (result.error || !matches(saved) || saved.order !== order || !saved.used ||
          Date.parse(saved.used) !== time || saved.receipt !== receipt) throw Error();
        setRows((prev) => prev?.map((r) => r.order === order ? saved : r));
      } else {
        setRows(undefined);
        const result = await supabase.rpc("assistant_usage_orders" as never, scope as never);
        const list = usageRow.array().parse(result.data);
        if (result.error || !list.every(matches) || new Set(list.map((r) => r.order)).size !== list.length) throw Error();
        setRows(list);
      }
    } catch {
      setRows(undefined);
      setMessage("Chưa xác minh được kết quả. Tải lại danh sách để đối chiếu trước khi thử lại.");
    } finally {
      setBusy(false);
    }
  }
  return <fieldset disabled={busy} className="space-y-2 text-sm">
    <button className={action} type="button" onClick={() => request()}>{message && !rows ? "Tải lại danh sách" : "Đối chiếu " + label}</button>
    {message && <p role="alert">{message}</p>}
    {rows?.length === 0 && <p>Không có đơn đủ điều kiện trong khung giờ này. Đơn nhiều đêm chỉ ghi nhận phòng ở đêm đầu. Đối chiếu lưu trú riêng cho từng đêm.</p>}
    {rows?.map((r) => <div key={r.order} className="space-y-2 break-all border-t border-white/10 py-2">
      <p>Đơn {r.order}</p>
      {r.used ? <p>Đã {label} · {display(r.used)} · {r.receipt}</p> :
        <form className="space-y-2" onSubmit={(e) => {
          e.preventDefault();
          void request(r.order, new FormData(e.currentTarget));
        }}>
          <label className="block">Giờ thực tế (UTC)<input className={field} required type="datetime-local" name="used" /></label>
          <label className="block">Mã chứng từ nội bộ<input className={field} required minLength={3} maxLength={80} name="receipt" /></label>
          <p>Không nhập thông tin cá nhân. Xác nhận này không ghi nhận thanh toán.</p>
          <button className={primary} type="submit">Xác nhận khách đã {label}</button>
        </form>}
    </div>)}
  </fieldset>;
}

const nightRow = z.object({
  club: z.string(), slot: z.string().uuid(), order: z.string().uuid(),
  start: z.string().datetime({ offset: true }), after: z.string().datetime({ offset: true }),
  ready: z.boolean(), proof: z.string().uuid().nullable(),
  receipt: z.string().regex(/^[A-Z0-9][A-Z0-9._/-]{2,79}$/).nullable(),
}).refine(r => (r.proof === null) === (r.receipt === null) && Date.parse(r.start) < Date.parse(r.after));
type NightRow = z.infer<typeof nightRow>;

function RoomNight({ item }: { item: Slot }) {
  const [rows, setRows] = useState<NightRow[]>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const matches = (r: NightRow) => r.club === item.club_id && r.slot === item.id &&
    Date.parse(r.start) === Date.parse(item.starts_at);
  async function request(row?: NightRow, form?: FormData) {
    if (busy) return;
    const scope = { p_club: item.club_id, p_slot: item.id };
    const receipt = String(form?.get("nightReceipt") ?? "").trim().toUpperCase();
    if (row) {
      if (!row.ready || row.proof || !matches(row) || !/^[A-Z0-9][A-Z0-9._/-]{2,79}$/.test(receipt)) {
        setNotice("Kiểm tra đêm lưu trú và mã chứng từ.");
        return;
      }
      if (!window.confirm("Xác nhận khách đã ở đêm bắt đầu " + display(row.start) +
        " cho đơn " + row.order + " theo chứng từ " + receipt + "? Không thể ghi đè.")) return;
    }
    setBusy(true);
    setNotice("");
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      if (!row) {
        setRows(undefined);
        const result = await supabase.rpc("assistant_room_night_orders" as never, scope as never);
        const list = nightRow.array().parse(result.data);
        if (result.error || !list.every(matches) || new Set(list.map(r => r.order)).size !== list.length) throw Error();
        setRows(list);
      } else {
        const result = await supabase.rpc("assistant_verify_room_night" as never,
          { ...scope, p_order: row.order, p_receipt: receipt } as never);
        const saved = nightRow.parse(result.data);
        if (result.error || !matches(saved) || saved.order !== row.order || !saved.ready ||
          !saved.proof || saved.receipt !== receipt) throw Error();
        setRows(prev => prev?.map(r => r.order === row.order ? saved : r));
        setNotice("Đã ghi nhận một đêm. Nếu báo cáo ngày này đã chốt, hãy tạo bản điều chỉnh để cập nhật.");
      }
    } catch {
      setRows(undefined);
      setNotice("Chưa xác minh được đêm lưu trú. Tải lại danh sách để đối chiếu trước khi thử lại.");
    } finally {
      setBusy(false);
    }
  }
  return <fieldset disabled={busy} className="min-w-0 space-y-2 text-sm">
    <button className={action} type="button" onClick={() => request()}>Đối chiếu đêm lưu trú</button>
    {notice && <p role="status">{notice}</p>}
    {rows?.length === 0 && <p>Chưa có đơn nhận phòng đủ điều kiện cho đêm này.</p>}
    {rows?.map(row => <div key={row.order} className="space-y-2 border-t border-white/10 py-2">
      <p className="break-all">Đơn {row.order}</p>
      <p>Đêm bắt đầu {display(row.start)}</p>
      {row.proof ? <div className="break-all">
        <p>Đã xác minh · {row.receipt}</p>
        <p>Mã xác nhận {row.proof}</p>
      </div> : !row.ready ? <p>Có thể xác nhận từ {display(row.after)}.</p> :
        <form className="space-y-2" onSubmit={e => {
          e.preventDefault();
          void request(row, new FormData(e.currentTarget));
        }}>
          <label className="block">Mã chứng từ cho đêm này
            <input className={field} name="nightReceipt" required minLength={3} maxLength={80} />
          </label>
          <p>Dùng mã riêng cho từng đêm, không nhập thông tin cá nhân. Thao tác này không thu tiền.</p>
          <button className={primary} type="submit">Xác nhận khách đã lưu trú</button>
        </form>}
    </div>)}
  </fieldset>;
}
