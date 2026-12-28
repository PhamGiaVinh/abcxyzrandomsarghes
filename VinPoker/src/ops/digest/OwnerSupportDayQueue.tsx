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
export default function Queue({ club }: { club: string }) {
  const [data, setData] = useState<z.infer<typeof schema>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function load() {
    if (busy) return;
    setBusy(true);
    setError(false);
    setData(undefined);
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const { data, error } = await supabase.rpc(
        "assistant_sla_queue" as never,
        { p_club: club } as never,
      );
      const value = schema.parse(data);
      if (error || value.club !== club) throw Error();
      for (const c of value.pending) {
        if (c.zone) new Intl.DateTimeFormat("vi-VN", { timeZone: c.zone });
      }
      setData(value);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-2 border-t border-white/10 pt-3">
      <button
        type="button"
        className="min-h-11 rounded-xl border border-emerald-300/40 px-3"
        disabled={busy}
        onClick={load}
      >
        {busy ? "Đang tải…" : "Xem hạn phản hồi hiện tại"}
      </button>
      {error && (
        <p role="alert">
          Chưa tải được hạn phản hồi. Hãy kiểm tra quyền CSKH và thử lại.
        </p>
      )}
      {data && (
        <>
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
