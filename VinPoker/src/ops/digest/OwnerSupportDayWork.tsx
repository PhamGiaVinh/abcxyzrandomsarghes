import { useRef, useState } from "react";
import { z } from "zod";

const kinds = {
  faq: "Hỏi đáp",
  registration: "Đăng ký",
  room: "Phòng",
  ride: "Xe",
  food: "Ẩm thực",
  other: "Khác",
};
const locales = ["vi", "en", "zh-CN", "ja", "ko", "th"] as const;
const levels = ["Đơn giản", "Trung bình", "Phức tạp"];
const uuid = z.string().uuid();
const seconds = z.number().int().nonnegative();
const row = z.object({
  id: uuid,
  locale: z.enum(locales),
  kind: z.enum(["faq", "registration", "room", "ride", "food", "other"])
    .nullable(),
  complexity: z.number().int().min(1).max(3).nullable(),
  handling: seconds.nullable(),
  rework: seconds.nullable(),
  n: z.number().int().positive().nullable(),
  samples: z.array(uuid).nullable(),
  median: z.number().positive().nullable(),
  saved: z.number().nullable(),
}).refine((c) => {
  if (
    [c.complexity, c.handling, c.rework].some((v) =>
      (v === null) !== (c.kind === null)
    )
  ) return false;
  if (c.samples === null) {
    return c.n === null && c.median === null && c.saved === null;
  }
  return c.n === c.samples.length && new Set(c.samples).size === c.n &&
    c.median !== null &&
    c.handling !== null && c.rework !== null &&
    c.saved === c.median - c.handling - c.rework;
});
const schema = z.object({
  club: z.string(),
  day: z.string(),
  revision: seconds,
  from: z.string(),
  until: z.string(),
  cases: z.array(row),
  savedSeconds: z.number().nullable(),
});
type Props = { club: string; day: string; revision: number; ids: string[]; verified?: Record<string,string> };
const field = "block min-h-11 w-full rounded-lg bg-slate-900 px-2";
const button =
  "min-h-11 rounded-lg border border-emerald-300/40 px-3 disabled:opacity-50";
function shift(day: string, days: number) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
export default function Work({ club, day, revision, ids, verified }: Props) {
  const [from, setFrom] = useState(() => shift(day, -30));
  const [until, setUntil] = useState(() => shift(day, -1));
  const [report, setReport] = useState<z.infer<typeof schema>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editor, setEditor] = useState("");
  const lock = useRef(false);
  const sample = editor === "sample";
  const [frozen, setFrozen] = useState(false);
  async function run(form?: FormData, receipt = false) {
    if (lock.current || (receipt ? !!form : !from || !until || from > until || until >= day)) return;
    const start = receipt ? shift(day, -30) : from;
    const end = receipt ? shift(day, -1) : until;
    const id = sample ? String(form?.get("reference") ?? "").trim() : editor;
    if (
      form &&
      (!uuid.safeParse(id).success ||
        (sample ? ids.includes(id) : !ids.includes(id)))
    ) {
      setError("Kiểm tra mã UUID của phiếu gốc.");
      return;
    }
    if (
      form &&
      !window.confirm("Lưu số đo cho " + id + "? Không thể ghi đè sau khi lưu.")
    ) return;
    lock.current = true;
    setFrozen(receipt);
    if (receipt) setEditor("");
    setBusy(true);
    setError("");
    setNotice("");
    setReport(undefined);
    let saved = false;
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      if (form) {
        const result = await supabase.rpc("assistant_record_work" as never, {
          p_club: club,
          p_id: id,
          p_kind: form.get("kind"),
          p_complexity: Number(form.get("level")),
          p_seconds: Number(form.get("seconds")),
          p_rework: sample ? null : Number(form.get("rework")),
          p_reference_day: sample ? form.get("date") : null,
          p_locale: sample ? form.get("locale") : null,
        } as never);
        if (result.error || result.data !== true) throw Error();
        saved = true;
        setNotice("Đã lưu số đo · " + id);
        setEditor("");
      }
      const { data, error } = await supabase.rpc(
        (receipt ? "assistant_effort_receipt" : "assistant_work_report") as never,
        {
          p_club: club,
          p_day: day,
          p_revision: revision,
          ...(receipt ? {} : { p_from: from, p_until: until }),
        } as never,
      );
      if (receipt && !error && data === null) {
        setNotice("Chưa có số liệu bản tin được Telegram xác nhận tiếp nhận cho phiên bản này.");
        return;
      }
      const r = schema.parse(data);
      const keys = new Set(r.cases.map((c) => c.id));
      const total = r.cases.length && r.cases.every((c) => c.saved !== null)
        ? r.cases.reduce((s, c) => s + c.saved!, 0)
        : null;
      if (
        error || r.club !== club || r.day !== day || r.revision !== revision ||
        r.from !== start || r.until !== end ||
        keys.size !== r.cases.length || keys.size !== ids.length ||
        ids.some((id) => !keys.has(id)) ||
        r.savedSeconds !== total
      ) throw Error();
      setReport(r);
    } catch {
      setError(
        form && !saved
          ? "Chưa xác minh được lần lưu. Dùng lại đúng mã và số đo để thử lại."
          : "Chưa đối chiếu được báo cáo thời gian. Vui lòng tải lại.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  if (!ids.length) return null;
  return (
    <details className="border-t border-white/10 py-3">
      <summary className="cursor-pointer">
        Thời gian tiết kiệm · {verified ? "Phiếu AI đủ điều kiện và phiếu nhân viên đã đóng" : "Phiếu đã chuyển nhân viên và đóng"}
      </summary>
      <p className="my-2 text-sm">
        Ước tính cập nhật riêng cho bản{" "}
        {revision}. Lấy trung vị thời gian làm thủ công cùng loại, ngôn ngữ và
        độ phức tạp trừ thời gian xử lý và sửa lại. Loại phiếu đóng do đổi liên
        kết.
      </p>
      <fieldset disabled={busy} className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-2">
          <label>
            Mẫu từ ngày<input
              className={field}
              type="date"
              value={from}
              max={until}
              onChange={(e) => {
                setFrom(e.target.value);
                setReport(undefined);
                setEditor("");
              }}
            />
          </label>
          <label>
            Đến hết ngày<input
              className={field}
              type="date"
              value={until}
              min={from}
              max={shift(day, -1)}
              onChange={(e) => {
                setUntil(e.target.value);
                setReport(undefined);
                setEditor("");
              }}
            />
          </label>
        </div>
        <button
          type="button"
          className={button}
          disabled={!from || !until || from > until || until >= day}
          onClick={() => run()}
        >
          Đối chiếu thời gian
        </button>
        <button type="button" className={button} onClick={() => run(undefined, true)}>
          Xem số liệu bản tin Telegram
        </button>
        {notice && <p role="status" className="break-all">{notice}</p>}
        {error && <p role="alert">{error}</p>}
        {report && (
          <>
            {frozen && <p>Bản tin Telegram · {report.from} đến {report.until} · Số liệu tại lúc lập bản tin</p>}
            <strong className="block">
              {report.savedSeconds === null
                ? "Chưa đủ số đo để ước tính"
                : "Tiết kiệm ước tính · " +
                  report.savedSeconds.toLocaleString("vi-VN") + " giây"}
            </strong>
            {!frozen && (
              <button type="button" className={button} onClick={() => setEditor("sample")}>
                Thêm mẫu trước khi dùng AI
              </button>
            )}
            {report.cases.map((c) => (
              <div key={c.id} className="break-words rounded-lg bg-white/5 p-3">
                <p>{verified?.[c.id] ? "AI · Tin "+verified[c.id] : "Nhân viên"} · {c.id} · {c.locale}</p>
                {c.kind
                  ? (
                    <>
                      <p>
                        {kinds[c.kind]} · {levels[c.complexity! - 1]} · Xử lý
                        {" "}
                        {c.handling} giây · Sửa lại {c.rework} giây
                      </p>
                      {c.samples
                        ? (
                          <details>
                            <summary>
                              Trung vị {c.median} giây · {c.n} mẫu · Chênh lệch
                              {" "}
                              {c.saved} giây
                            </summary>
                            {c.samples.map((id) => <p key={id}>{id}</p>)}
                          </details>
                        )
                        : <p>Thiếu mẫu phù hợp</p>}
                    </>
                  )
                  : frozen ? <p>Chưa có số đo khi lập bản tin</p> : (
                    <button
                      type="button"
                      className={button}
                      onClick={() => setEditor(c.id)}
                    >
                      Nhập thời gian thực làm
                    </button>
                  )}
              </div>
            ))}
          </>
        )}
        {editor && (
          <form
            key={editor}
            className="grid gap-3 rounded-lg border p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void run(new FormData(e.currentTarget));
            }}
          >
            <strong className="break-all">
              {sample ? "Mẫu thủ công chưa dùng AI" : editor}
            </strong>
            {sample && (
              <>
                <label>
                  Mã phiếu gốc (UUID)<input
                    className={field}
                    name="reference"
                    required
                  />
                </label>
                <label>
                  Ngày làm thủ công<input
                    className={field}
                    type="date"
                    name="date"
                    required
                    min={from}
                    max={until}
                  />
                </label>
                <label>
                  Ngôn ngữ<select className={field} name="locale">
                    {locales.map((l) => <option key={l}>{l}</option>)}
                  </select>
                </label>
              </>
            )}
            <label>
              Nghiệp vụ<select className={field} name="kind">
                {Object.entries(kinds).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              Độ phức tạp<select className={field} name="level">
                {levels.map((l, i) => (
                  <option key={l} value={i + 1}>{l}</option>
                ))}
              </select>
            </label>
            <label>
              {sample
                ? "Tổng giây thực làm, kể cả sửa lại"
                : "Giây xử lý, chưa tính sửa lại"}
              <input
                type="number"
                min={sample ? 1 : 0}
                max={2147483647}
                required
                name="seconds"
                className={field}
              />
            </label>
            {!sample && (
              <label>
                Giây sửa sai và xử lý lại<input
                  type="number"
                  min="0"
                  required
                  max={2147483647}
                  name="rework"
                  className={field}
                />
              </label>
            )}
            <button className={button} type="submit">Lưu số đo</button>
            <button type="button" onClick={() => setEditor("")}>Hủy</button>
          </form>
        )}
      </fieldset>
    </details>
  );
}
