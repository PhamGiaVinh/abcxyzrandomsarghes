import { useInRouterContext, useNavigate } from "react-router-dom";
import { useRef, useState } from "react";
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
export const department = z.enum(["support","floor","cashier","tracker","service","security"]);
const count = z.number().int().nonnegative().safe();
const schema = z.object({
  live: z.object({
    total:count, staff:count, ai:count, review:count,
    requests:z.array(z.object({
      id:z.string().uuid(),source:z.string().regex(/^[1-9]\d{0,15}:\d{1,16}$/),
      opened_at:stamp,status:z.enum(["open","review"]),
    })),
  }).optional(),
  club: z.string(),
  asOf: stamp,
  unknownStaff: z.array(z.object({ticket:z.string().uuid(),request:z.string().uuid(),at:stamp})).optional(),
  openCases: z.array(z.object({
    id:z.string().uuid(),dept:department,state:z.enum(["waiting","assigned"]),
    opened_at:stamp,first_at:stamp.nullable(),
  })).optional(),
  pending: z.array(z.object({
    id: z.string().uuid(),
    dept: department,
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
    instant(c.opened_at) <= instant(v.asOf) && (c.due === null
      ? c.overdue === null
      : c.revision !== null && !!c.zone && c.overdue !== null &&
        instant(c.due) >= instant(c.opened_at) && c.overdue === (instant(c.due) < instant(v.asOf)))
  )
).refine(v=>{
  if (!v.openCases) return v.unknownStaff === undefined && v.live === undefined;
  if (v.live) {
    const {requests,total,ai,staff,review}=v.live;
    if (staff!==v.openCases.length || total!==staff+ai || ai+review!==requests.length ||
        ai!==requests.filter(row=>row.status==="open").length ||
        new Set(requests.map(row=>row.source)).size!==requests.length ||
        new Set(requests.map(row=>row.id)).size!==requests.length ||
        requests.some(row=>instant(row.opened_at)>instant(v.asOf))) return false;
  }
  if (v.unknownStaff) {
    const opened = new Map(v.openCases.map(row=>[row.id,instant(row.opened_at)]));
    const requests = new Set<string>();
    for (const message of v.unknownStaff) {
      const start=opened.get(message.ticket);
      if (start===undefined || requests.has(message.request) ||
          instant(message.at)<start || instant(message.at)>instant(v.asOf)) return false;
      requests.add(message.request);
    }
  }
  const pending = new Map(v.pending.map(row=>[row.id,row]));
  const seen = new Set<string>();
  for (const row of v.openCases) {
    if (seen.has(row.id) || instant(row.opened_at)>instant(v.asOf)) return false;
    seen.add(row.id);
    if (row.first_at!==null) {
      if (instant(row.first_at)<instant(row.opened_at) || instant(row.first_at)>instant(v.asOf)) return false;
      continue;
    }
    const match=pending.get(row.id);
    if (!match || match.dept!==row.dept || instant(match.opened_at)!==instant(row.opened_at)) return false;
    pending.delete(row.id);
  }
  return pending.size===0;
});
// Compare the server's PostgreSQL timestamps without losing sub-millisecond
// ordering at the deadline. Nothing here depends on the device clock.
export function instant(value: string) {
  const fraction = value.match(/\.(\d+)/)?.[1] ?? "";
  return Date.parse(value) * 1000 + Number(fraction.padEnd(6, "0").slice(3, 6));
}
function elapsed(asOf: string, since: string) {
  const minutes = Math.floor((instant(asOf) - instant(since)) / 60_000_000);
  if (!minutes) return "dưới 1 phút";
  if (minutes < 60) return minutes + " phút";
  return Math.floor(minutes / 60) + " giờ" + (minutes % 60 ? " " + minutes % 60 + " phút" : "");
}
type QueueData = z.infer<typeof schema>;
function Priorities({ data, jump }: { data: QueueData; jump: (id: string) => void }) {
  const { pending, asOf } = data;
  if (!pending.length) return <p>Không còn phiếu chờ phản hồi đầu tiên.</p>;
  let oldest = pending[0];
  let late: QueueData["pending"][number] | undefined;
  for (const row of pending) {
    if (instant(row.opened_at) < instant(oldest.opened_at)) oldest = row;
    if (row.overdue && row.due && (!late || instant(row.due) < instant(late.due!))) late = row;
  }
  const same = late === oldest;
  const wait = elapsed(asOf, oldest.opened_at);
  const style = "block w-full min-h-11 rounded-xl border px-3 py-2 text-left text-sm";
  return <div className="space-y-2">
    {late && <button type="button" className={style + " border-amber-300/40 text-amber-200"}
      onClick={() => jump(late.id)}>
      Quá hạn lâu nhất · {departments[late.dept]} · {elapsed(asOf, late.due!)}
      {same && <span className="block">Chờ phản hồi lâu nhất · {wait}</span>}
      <span className="block underline">Xem phiếu</span>
    </button>}
    {!same && <button type="button" className={style + " border-emerald-300/40"}
      onClick={() => jump(oldest.id)}>
      Chờ phản hồi lâu nhất · {departments[oldest.dept]} · {wait}
      <span className="block underline">Xem phiếu</span>
    </button>}
    <p className="text-sm">Thời gian chờ tính từ lúc mở phiếu, gồm cả ngoài giờ phục vụ.</p>
  </div>;
}
type Cutoff = { revision: number; end: string; waiting: string[]; assigned: string[] };
function OpenInbox({club,ticket}:{club:string;ticket:string}) {
  const navigate=useNavigate();
  return <button type="button" className="min-h-11 text-emerald-200 underline"
    onClick={()=>navigate("/cashier?tab=support",{state:{supportTarget:{club,ticket}}})}>
    Tìm trong hộp thư CSKH
  </button>;
}
function LiveBacklog({data}:{data:QueueData}) {
  if (!data.openCases) return null;
  if (!data.live) return <p>Chưa đủ dữ liệu để tính tổng tồn CSKH.</p>;
  const {total,ai,staff,review,requests}=data.live;
  return <section aria-label="Tồn CSKH toàn CLB" className="space-y-2 rounded-xl border border-emerald-300/40 p-3 text-sm">
    <h4 className="text-lg font-semibold text-emerald-200">Toàn CLB · {total} yêu cầu còn mở</h4>
    <p>AI · {ai} / Nhân viên · {staff}</p>
    <p>Gồm cả yêu cầu từ ngày trước. Mỗi yêu cầu đã chuyển chỉ tính theo phiếu nhân viên còn mở bên dưới.</p>
    <p>Cập nhật {new Date(data.asOf).toLocaleString("vi-VN")} theo giờ thiết bị.</p>
    {(["open","review"] as const).map(status=>{
      const rows=requests.filter(row=>row.status===status);
      const label=status==="open" ? "AI còn mở · "+ai : "Chưa phân loại · "+review+" · Ngoài tổng";
      return rows.length ? <details key={status}>
        <summary className="cursor-pointer py-2">{label}</summary>
        <ul className="max-h-64 divide-y divide-white/10 overflow-auto">
          {rows.map(row=><li key={row.id} className="break-all py-2">
            <p>Nguồn {row.source} · {new Date(row.opened_at).toLocaleString("vi-VN")}</p>
            <code className="block select-all text-xs">{row.id}</code>
          </li>)}
        </ul>
      </details> : <p key={status}>{label}</p>;
    })}
  </section>;
}
function UnknownStaff({data}:{data:QueueData}) {
  const routed=useInRouterContext();
  if (!data.openCases) return null;
  if (!data.unknownStaff) return <p className="text-sm">Chưa có dữ liệu về tin nhân viên chưa rõ kết quả.</p>;
  const cases=new Map(data.openCases.map(row=>[row.id,row]));
  const groups=new Map<string,typeof data.unknownStaff>();
  for (const message of data.unknownStaff) {
    const group=groups.get(message.ticket);
    if (group) group.push(message);
    else groups.set(message.ticket,[message]);
  }
  return <section aria-label="Tin nhân viên chưa rõ kết quả" className="space-y-2 rounded-xl border border-white/15 p-3 text-sm">
    <h4 className={groups.size ? "font-semibold text-amber-200" : "font-semibold"}>
      Tin nhân viên chưa rõ kết quả · {data.unknownStaff.length} tin trên {groups.size} phiếu
    </h4>
    {groups.size>0 && <p>Trạng thái hiện tại của các phiếu còn mở trong danh sách trên. Kiểm tra lịch sử trước khi gửi lại.</p>}
    {Array.from(groups,([ticket,messages])=><details key={ticket} className="border-t border-white/10">
      <summary className="cursor-pointer break-all py-3">{departments[cases.get(ticket)!.dept]} · {messages.length} tin · Phiếu {ticket}</summary>
      <ul className="max-h-60 space-y-2 overflow-auto">
        {messages.map(m=><li key={m.request}>Ghi nhận lúc {new Date(m.at).toLocaleString("vi-VN")} theo giờ thiết bị
          <code className="block select-all break-all text-xs">{m.request}</code>
        </li>)}
      </ul>
      {routed && import.meta.env.VITE_ASSISTANT_INBOX==="true" && <OpenInbox club={data.club} ticket={ticket}/>}
    </details>)}
  </section>;
}
function OpenCases({data,cutoff}:{data:QueueData;cutoff?:Cutoff}) {
  const routed=useInRouterContext();
  const cases = data.openCases;
  if (!cases) return null;
  return <section aria-label="Phiếu còn mở theo bộ phận" className="space-y-2 rounded-xl border border-white/15 p-3">
    <h4 className="font-semibold text-emerald-200">{cutoff
      ? `Còn mở ${cases.length}/${cutoff.waiting.length+cutoff.assigned.length} phiếu tồn lúc 06:00 · Bản ${cutoff.revision}`
      : `Toàn CLB · ${cases.length} phiếu còn mở`}</h4>
    <p className="text-sm">Gồm cả phiếu đã phản hồi nhưng chưa đóng. Cập nhật {new Date(data.asOf).toLocaleString("vi-VN")} theo giờ thiết bị.</p>
    {Object.entries(departments).map(([dept,label])=>{
      const rows=cases.filter(c=>c.dept===dept);
      if (!rows.length) return null;
      return <details key={dept} className="border-t border-white/10">
        <summary className="cursor-pointer py-3">{label} · {rows.length} phiếu · {rows.filter(c=>c.state==="waiting").length} chờ nhận</summary>
        <ul className="max-h-72 overflow-auto text-sm">
          {rows.map(c=><li key={c.id} className="space-y-1 border-t border-white/10 py-2">
            <p className={c.first_at ? "" : "text-amber-200"}>{c.first_at?"Đã phản hồi":"Chưa có biên nhận"} · {c.state==="waiting"?"Chờ nhận":"Đang xử lý"}</p>
            <p>Mở lúc {new Date(c.opened_at).toLocaleString("vi-VN")}</p>
            {c.first_at && <p>Phản hồi đầu tiên lúc {new Date(c.first_at).toLocaleString("vi-VN")}</p>}
            <code className="block select-all break-all text-xs">{c.id}</code>
            {routed && import.meta.env.VITE_ASSISTANT_INBOX==="true" && <OpenInbox club={data.club} ticket={c.id}/>}
          </li>)}
        </ul>
      </details>;
    })}
  </section>;
}

export default function Queue({ club, onDenied, cutoff, showPolicy = true }: {
  club: string; onDenied?: () => void; cutoff?: Cutoff; showPolicy?: boolean;
}) {
  const rowsById = useRef(new Map<string, HTMLLIElement>());
  function jump(id: string) {
    const row = rowsById.current.get(id);
    const group = row?.closest("details");
    if (!row || !group) return;
    group.open = true;
    row.focus();
    row.scrollIntoView?.({ block: "center" });
  }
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
        if (!cutoff || instant(value.asOf) < instant(cutoff.end)) throw Error();
        const pending = value.pending.filter(row => tickets.has(row.id));
        const openCases=value.openCases?.filter(row=>tickets.has(row.id));
        if ((openCases ?? pending).some(row => instant(row.opened_at) >= instant(cutoff.end))) throw Error();
        const unknownStaff=value.unknownStaff?.filter(row=>tickets.has(row.ticket));
        setData({ ...value, pending, openCases, unknownStaff, live:undefined });
      } else setData(value);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-2 border-t border-white/10 pt-3">
      {onDenied && <p className="text-sm">Chọn “Xem hạn phản hồi hiện tại” để xem tổng tồn CSKH toàn CLB và phiếu theo bộ phận.</p>}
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
          {!filtered && <LiveBacklog data={data}/>}
          <OpenCases data={data} cutoff={filtered?cutoff:undefined}/>
          <UnknownStaff data={data}/>
          {filtered && cutoff && <div className="rounded-xl border border-white/10 p-3 text-sm">
            <strong>Còn chờ phản hồi đầu tiên · {data.pending.length}/{tickets.size} phiếu tồn lúc 06:00 · Bản {cutoff.revision}</strong>
            {!data.openCases && <p>Phiếu vắng mặt có thể đã nhận phản hồi hoặc đã đóng. Số liệu lúc chốt được giữ nguyên.</p>}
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
          <Priorities data={data} jump={jump} />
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
                    <li key={c.id} tabIndex={-1} className="break-words py-2 text-sm focus:ring-2 focus:ring-inset focus:ring-emerald-300"
                      ref={node => {
                        if (node) rowsById.current.set(c.id, node);
                        else rowsById.current.delete(c.id);
                      }}>
                      <p>Đã chờ {elapsed(data.asOf, c.opened_at)}</p>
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
