import { useState } from "react";
import { z } from "zod";

export const departments = {
  support: "CSKH",
  floor: "Điều hành sảnh",
  cashier: "Thu ngân",
  tracker: "Theo dõi giải",
  service: "Dịch vụ",
  security: "An ninh",
};
const stamp = z.string().datetime({ offset: true });
const schema = z.object({
  club: z.string(),
  asOf: stamp,
  pending: z.array(z.object({
    id: z.string().uuid(),
    dept: z.enum([
      "support",
      "floor",
      "cashier",
      "tracker",
      "service",
      "security",
    ]),
    destinations: z.array(
      z.enum(["floor", "cashier", "tracker", "service", "security"]),
    ).optional(),
    opened_at: stamp,
    revision: z.number().int().positive().nullable(),
    zone: z.string().nullable(),
    due: stamp.nullable(),
    overdue: z.boolean().nullable(),
  })),
}).refine((v) =>
  new Set(v.pending.map((c) => c.id)).size === v.pending.length &&
  v.pending.every((c) =>
    c.due === null
      ? c.overdue === null
      : c.revision !== null && !!c.zone && c.overdue !== null &&
        Date.parse(c.due) >= Date.parse(c.opened_at)
  )
);
type Cutoff = { revision: number; end: string; waiting: string[]; assigned: string[] };
export default function Queue({ club, onDenied, cutoff, showPolicy = true }: {
  club: string; onDenied?: () => void; cutoff?: Cutoff; showPolicy?: boolean;
}) {
  const [filtered, setFiltered] = useState(false);
  const tickets = new Set([...(cutoff?.waiting ?? []), ...(cutoff?.assigned ?? [])]);
  const [notice, setNotice] = useState("");
  async function route(id: string, dept: keyof typeof departments) {
    if (
      busy ||
      !window.confirm(
        "Phân phiếu " + id + " cho " + departments[dept] +
          "? Chỉ phân tuyến một lần, tính hạn từ lúc mở phiếu.",
      )
    ) return;
    setBusy(true);
    setNotice("");
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const result = await supabase.rpc(
        "assistant_sla_route" as never,
        { p_club: club, p_case: id, p_dept: dept } as never,
      );
      if (onDenied && (result.status === 401 || result.status === 403 || result.error?.code === "42501")) {
        setBusy(false);
        return onDenied();
      }
      if (result.error || result.data !== true) throw Error();
      setNotice("Đã phân tuyến SLA cho " + departments[dept]);
    } catch {
      setNotice("Chưa xác minh được phân tuyến. Kiểm tra lại danh sách.");
    }
    await load(filtered);
  }
  const [data, setData] = useState<z.infer<typeof schema>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function load(onlyCutoff: boolean) {
    if (busy) return;
    setBusy(true);
    setFiltered(onlyCutoff);
    setError(false);
    setData(undefined);
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const { data, error, status } = await supabase.rpc(
        "assistant_sla_queue" as never,
        { p_club: club } as never,
      );
      if (onDenied && (status === 401 || status === 403 || error?.code === "42501")) return onDenied();
      const value = schema.parse(data);
      if (error || value.club !== club) throw Error();
      for (const c of value.pending) {
        if (c.zone) new Intl.DateTimeFormat("vi-VN", { timeZone: c.zone });
      }
      if (onlyCutoff) {
        if (!cutoff || Date.parse(value.asOf) < Date.parse(cutoff.end)) throw Error();
        const pending = value.pending.filter(row => tickets.has(row.id));
        if (pending.some(row => Date.parse(row.opened_at) >= Date.parse(cutoff.end))) throw Error();
        setData({ ...value, pending });
      } else setData(value);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-2 border-t border-white/10 pt-3">
      {tickets.size > 0 && <button type="button" disabled={busy}
        className={btn + " mr-2"} onClick={() => { setNotice(""); void load(true); }}>
        Kiểm tra phản hồi của phiếu tồn lúc 06:00
      </button>}
      <button
        type="button"
        className="min-h-11 rounded-xl border border-emerald-300/40 px-3"
        disabled={busy}
        onClick={() => { setNotice(""); void load(false); }}
      >
        {busy ? "Đang tải…" : "Xem hạn phản hồi hiện tại"}
      </button>
      {showPolicy && <Policy club={club} />}
      {notice && <p aria-live="polite">{notice}</p>}
      {error && (
        <p role="alert">
          Chưa tải được hạn phản hồi. Hãy kiểm tra quyền CSKH và thử lại.
        </p>
      )}
      {data && (
        <>
          {filtered && cutoff && <div className="rounded-xl border border-white/10 p-3 text-sm">
            <strong>Còn chờ phản hồi đầu tiên · {data.pending.length}/{tickets.size} phiếu tồn lúc 06:00 · Bản {cutoff.revision}</strong>
            <p>Phiếu vắng mặt có thể đã nhận phản hồi hoặc đã đóng. Số liệu lúc chốt được giữ nguyên.</p>
          </div>}
          <p>
            Phiếu mở chưa có biên nhận phản hồi đầu tiên. Cập nhật{" "}
            {new Date(data.asOf).toLocaleString("vi-VN")} theo giờ thiết bị.
          </p>
          <p role="status" className="font-semibold text-amber-300">
            Quá hạn · {data.pending.filter((c) => c.overdue).length}{" "}
            / Chưa xác định hạn ·{" "}
            {data.pending.filter((c) => c.overdue === null).length}
          </p>
          {Object.entries(departments).map(([dept, label]) => {
            const rows = data.pending.filter((c) => c.dept === dept);
            if (!rows.length) return null;
            const late = rows.filter((c) => c.overdue).length;
            return (
              <details key={dept} open={late > 0}>
                <summary className="cursor-pointer py-2">
                  {label} · {late} quá hạn · {rows.length} đang chờ
                </summary>
                <ul className="max-h-64 overflow-auto">
                  {rows.map((c) => (
                    <li className="break-words py-2 text-sm" key={c.id}>
                      <p className={c.overdue ? "text-amber-300" : ""}>
                        {c.due
                          ? (c.overdue ? "Quá hạn" : "Đến hạn") + " · " +
                            new Date(c.due).toLocaleString("vi-VN", {
                              timeZone: c.zone!,
                            }) + " · " + c.zone + " · Bản " + c.revision
                          : "Chưa xác định hạn"}
                      </p>
                      {c.id}
                      {!!c.destinations?.length && (
                        <div className="flex flex-wrap gap-2">
                          {c.destinations.map((d) => (
                            <button
                              type="button"
                              className={btn}
                              key={d}
                              disabled={busy}
                              onClick={() => route(c.id, d)}
                            >
                              Phân SLA · {departments[d]}
                            </button>
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </details>
            );
          })}
        </>
      )}
    </section>
  );
}

const btn = "min-h-11 rounded-xl border border-emerald-300/40 px-3";
const input = "block w-full min-h-11 bg-slate-900 rounded-lg px-2";
const base = z.object({
  club_id: z.string(),
  dept: z.string(),
  revision: z.number().int().nonnegative(),
  zone: z.string(),
});
const rule = base.extend({
  opens: z.string(),
  closes: z.string(),
  minutes: z.number().int().min(1).max(1440),
  weekdays: z.array(z.number().int().min(1).max(7)).min(1),
  enabled: z.boolean(),
});
export function Policy({ club }: { club: string }) {
  const [dept, setDept] = useState("support");
  const [busy, setBusy] = useState(false);
  const [current, setCurrent] = useState<z.infer<typeof rule> | null>();
  const [zone, setZone] = useState("");
  const [message, setMessage] = useState("");
  async function update(form?: FormData) {
    if (busy) return;
    const days = form?.getAll("days").map(Number);
    if (form && !days?.length) {
      setMessage("Chọn ít nhất một ngày phục vụ.");
      return;
    }
    if (
      form &&
      !window.confirm(
        "Lưu chính sách SLA cho phiếu mới của " +
          departments[dept as keyof typeof departments] + "?",
      )
    ) return;
    setBusy(true);
    setMessage("");
    const revision = current?.revision ?? 0;
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const { data, error } = await supabase.rpc(
        "assistant_sla_rule" as never,
        {
          p_club: club,
          p_dept: dept,
          p_expected: form ? revision : null,
          p_days: days ?? null,
          p_open: form?.get("opens") ?? null,
          p_close: form?.get("closes") ?? null,
          p_minutes: form ? Number(form.get("minutes")) : null,
          p_enabled: form ? form.has("enabled") : null,
        } as never,
      );
      const v = base.parse(data);
      if (
        error || v.club_id !== club || v.dept !== dept ||
        (form && v.revision !== revision + 1)
      ) throw Error();
      setZone(v.zone);
      setCurrent(v.revision ? rule.parse(data) : null);
      if (form) {
        setMessage("Đã lưu bản " + v.revision + " cho phiếu mở từ bây giờ.");
      }
    } catch {
      setCurrent(undefined);
      setMessage(
        "Chưa xác minh được chính sách. Chủ CLB cần tải lại để đối chiếu.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="py-2">
      <summary className="cursor-pointer">
        Cấu hình hạn phản hồi cho chủ CLB
      </summary>
      <fieldset disabled={busy} className="space-y-3 py-3">
        <label>
          Bộ phận SLA<select
            className={input}
            value={dept}
            onChange={(e) => {
              setDept(e.target.value);
              setCurrent(undefined);
              setMessage("");
            }}
          >
            {Object.entries(departments).map(([id, name]) => (
              <option key={id} value={id}>{name}</option>
            ))}
          </select>
        </label>
        <button type="button" className={btn} onClick={() => update()}>
          Đọc chính sách
        </button>
        {message && <p aria-live="polite">{message}</p>}
        {current !== undefined && (
          <form
            key={dept + (current?.revision ?? 0)}
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void update(new FormData(e.currentTarget));
            }}
          >
            <p>
              {zone} · {current ? "Bản " + current.revision : "Chưa cấu hình"}
            </p>
            <p>
              Ngày bắt đầu ca. Giờ kết thúc sớm hơn là ca qua đêm, hai giờ bằng
              nhau là 24 giờ. Ca tối thiểu 60 phút.
            </p>
            <div className="flex flex-wrap gap-3">
              {["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((d, i) => (
                <label key={d}>
                  <input
                    type="checkbox"
                    name="days"
                    value={i + 1}
                    defaultChecked={current?.weekdays.includes(i + 1) ?? false}
                  />{" "}
                  {d}
                </label>
              ))}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <label>
                Bắt đầu<input
                  className={input}
                  type="time"
                  name="opens"
                  required
                  defaultValue={current?.opens.slice(0, 5)}
                />
              </label>
              <label>
                Kết thúc<input
                  className={input}
                  type="time"
                  name="closes"
                  required
                  defaultValue={current?.closes.slice(0, 5)}
                />
              </label>
            </div>
            <label>
              Hạn phản hồi (phút phục vụ)<input
                className={input}
                type="number"
                required
                min={1}
                max={1440}
                name="minutes"
                defaultValue={current?.minutes}
              />
            </label>
            <label className="block">
              <input
                type="checkbox"
                name="enabled"
                defaultChecked={current?.enabled ?? false}
              />{" "}
              Bật cho phiếu mới
            </label>
            <button className={btn} type="submit">Lưu chính sách SLA</button>
          </form>
        )}
      </fieldset>
    </details>
  );
}
