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

function Arrivals({ item }: { item: Slot }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [items, setItems] = useState<z.infer<typeof arrival>[]>();
  async function load() {
    setBusy(true);
    setFailed(false);
    setItems(undefined);
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const result = await supabase.rpc("assistant_arrival_list" as never, {
        p_club: item.club_id,
        p_slot: item.id,
      } as never);
      const data = arrival.array().parse(result.data);
      if (result.error || data.some((r) =>
        r.club_id !== item.club_id || r.slot !== item.id ||
        Date.parse(r.pickup) !== Date.parse(item.starts_at)
      )) throw Error();
      setItems(data);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2">
      <button type="button" className={action} disabled={busy} onClick={load}>
        {busy ? "Đang tải…" : items ? "Cập nhật giờ đến" : "Xem chuyến bay"}
      </button>
      {failed && <p role="alert">Không tải được giờ đến.</p>}
      {items?.length === 0 && <p>Chưa có khách chia sẻ giờ đến.</p>}
      {items?.map((r) => (
        <article key={r.ride} className="border-t border-white/10 pt-2 text-sm">
          <p><strong>{r.flight}</strong> · Dự kiến đến {display(r.eta)}</p>
          <p>Khách cập nhật lúc {display(r.confirmed_at)}</p>
          <p className="break-all font-mono text-xs">Đơn xe {r.ride}</p>
          {r.needs_review && (
            <p className="font-semibold text-amber-300">
              Giờ đến trùng hoặc sau giờ xe chạy. Cần liên hệ khách.
            </p>
          )}
        </article>
      ))}
    </div>
  );
}
