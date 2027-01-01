import { useEffect, useRef, useState } from "react";
import { z } from "zod";

import { effortLabel, kinds, levels, locales, uuid, schema, shift, verifyWork, type Props } from "./ownerWorkEvidence";
const field = "block min-h-11 w-full rounded-lg bg-slate-900 px-2";
const button =
  "min-h-11 rounded-lg border border-emerald-300/40 px-3 disabled:opacity-50";
type Baseline = {kind:keyof typeof kinds;locale:typeof locales[number];complexity:number};
function Coverage({cases,onSample}:{cases:z.infer<typeof schema>["cases"];onSample?:(group:Baseline)=>void}) {
  const gaps=new Map<string,Baseline & {count:number}>();
  for (const c of cases) {
    if (!c.kind || !c.complexity || c.samples) continue;
    const key=[c.kind,c.locale,c.complexity].join("/");
    const existing=gaps.get(key);
    if (existing) existing.count++;
    else gaps.set(key,{kind:c.kind,locale:c.locale,complexity:c.complexity,count:1});
  }
  const measured = cases.filter(c => c.saved !== null).length;
  const missingTime = cases.filter(c => c.kind === null).length;
  const missingSample = cases.length - measured - missingTime;
  if (!cases.length) return <p>Không có phiếu đủ điều kiện.</p>;
  return <div className="text-sm">
    <p>Đủ dữ liệu {measured}/{cases.length} phiếu</p>
    {missingTime > 0 && <p>Thiếu thời gian xử lý và sửa lại · {missingTime} phiếu</p>}
    {missingSample > 0 && <p>Thiếu mẫu thủ công phù hợp · {missingSample} phiếu</p>}
    {gaps.size>0 && <ul className="mt-2 space-y-2">
      {Array.from(gaps,([key,group])=>{
        const label=[kinds[group.kind],group.locale,levels[group.complexity-1],group.count+" phiếu"].join(" · ");
        return <li key={key}>{onSample
          ? <button type="button" className={button+" text-left"} onClick={()=>onSample(group)}>Bổ sung mẫu · {label}</button>
          : label}</li>;
      })}
    </ul>}
  </div>;
}

type WorkReport=z.infer<typeof schema>;

function TimeBreakdown({report}:{report:WorkReport}) {
  if (report.savedSeconds===null) return null;
  // verifyWork requires a complete set for any published total. Follow-ups
  // contribute labour only, even when their reference samples are available.
  let manual=0,handling=0,rework=0;
  for (const c of report.cases) {
    if (c.median===null || c.handling===null || c.rework===null) return null;
    if (!c.previous) manual+=c.median;
    handling+=c.handling;
    rework+=c.rework;
  }
  return <p>Thủ công ước tính {manual.toLocaleString("vi-VN")} giây · Tổng xử lý {handling.toLocaleString("vi-VN")} giây · Sửa lại {rework.toLocaleString("vi-VN")} giây</p>;
}

export function FrozenWork({report,verified}:{report:WorkReport;verified?:Props["verified"]}) {
  const [expanded,setExpanded]=useState(false);
  return <details onToggle={e=>setExpanded(e.currentTarget.open)}>
    <summary className="min-h-11 cursor-pointer py-3 text-emerald-200 underline">Xem cách tính và mã phiếu</summary>
    {expanded && <section aria-label={"Số đo đã lưu · Bản "+report.revision} className="space-y-2">
      <h4 className="font-semibold">Số đo đã lưu · Bản {report.revision}</h4>
      <p>Lấy trung vị thủ công cùng loại, ngôn ngữ và độ phức tạp, trừ thời gian xử lý và sửa lại. Phiếu tiếp nối không cộng thêm trung vị.</p>
      <TimeBreakdown report={report}/>
      <Coverage cases={report.cases}/>
      <WorkCases report={report} verified={verified} missing="Chưa có số đo khi lập bản tin"/>
    </section>}
  </details>;
}

export default function Work({ club, day, revision, ids, verified, pinned, onDenied }: Props & {
  pinned?: boolean;
  onDenied?: () => void;
}) {
  const [from, setFrom] = useState(() => shift(day, -30));
  const [until, setUntil] = useState(() => shift(day, -1));
  const [report, setReport] = useState<z.infer<typeof schema>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editor, setEditor] = useState<string | Baseline>("");
  const lock = useRef(false);
  const group = typeof editor==="string" ? undefined : editor;
  const sample = editor === "sample" || !!group;
  const [frozen, setFrozen] = useState(false);
  async function run(form?: FormData, receipt = false) {
    if ((pinned && !receipt) || lock.current || (receipt ? !!form : !from || !until || from > until || until >= day)) return;
    const start = receipt ? shift(day, -30) : from;
    const end = receipt ? shift(day, -1) : until;
    const id = sample ? String(form?.get("reference") ?? "").trim() : String(editor);
    if (
      form &&
      (!uuid.safeParse(id).success ||
        (sample ? ids.includes(id) : !ids.includes(id)))
    ) {
      setError("Kiểm tra mã UUID của phiếu gốc.");
      return;
    }
    if (form) {
      const kind = String(form.get("kind")) as keyof typeof kinds;
      const details = sample
        ? kinds[kind]+" · "+form.get("locale")+" · "+levels[Number(form.get("level"))-1]+
          "\n"+form.get("date")+" · "+form.get("seconds")+" giây"
        : kinds[kind]+" · "+levels[Number(form.get("level"))-1]+"\nXử lý "+form.get("seconds")+
          " giây · Sửa lại "+form.get("rework")+" giây";
      if (!window.confirm("Lưu số đo cho "+id+"?\n"+details+"\nKhông thể ghi đè sau khi lưu.")) return;
    }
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
      const { data, error, status } = await supabase.rpc(
        (receipt ? "assistant_effort_receipt" : "assistant_work_report") as never,
        {
          p_club: club,
          p_day: day,
          p_revision: revision,
          ...(receipt ? {} : { p_from: from, p_until: until }),
        } as never,
      );
      if (onDenied && (status===401 || status===403 || error?.code==="42501")) return onDenied();
      if (receipt && !error && data === null) {
        setNotice("Chưa có số liệu bản tin được Telegram xác nhận tiếp nhận cho phiên bản này.");
        return;
      }
      if (error) throw Error();
      const r = verifyWork(data, {club,day,revision,ids,verified}, start, end);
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
  // The parent remounts this panel on club, day or revision changes.
  const requested = useRef(false);
  useEffect(()=>{
    if (!pinned || !ids.length || requested.current) return;
    requested.current=true;
    void run(undefined,true);
  },[pinned,ids.length]);
  if (!ids.length) return null;
  return (
    <details data-morning="work" className="border-t border-white/10 py-3">
      <summary className="cursor-pointer">
        Thời gian tiết kiệm · {verified ? "Phiếu AI đủ điều kiện và phiếu nhân viên đã đóng" : "Phiếu đã chuyển nhân viên và đóng"}
      </summary>
      <p className="my-2 text-sm">
        {pinned ? "Số đo đã lưu khi lập bản tin" : "Ước tính cập nhật riêng cho bản"}{" "}
        {revision}. Lấy trung vị thời gian làm thủ công cùng loại, ngôn ngữ và
        độ phức tạp trừ thời gian xử lý và sửa lại. Loại phiếu đóng do đổi liên
        kết.
      </p>
      <fieldset disabled={busy} className="space-y-3">
        {!pinned && <>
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
        </>}
        {busy && <p role="status">Đang đọc số đo…</p>}
        {(!pinned || (!busy && !report)) && <button type="button" className={button} onClick={() => run(undefined, true)}>
          {pinned ? "Thử đọc lại bản tin" : "Xem số liệu bản tin Telegram"}
        </button>}
        {notice && <p role="status" className="break-all">{notice}</p>}
        {error && <p role="alert">{error}</p>}
        {report && (
          <>
            {frozen && <p>Bản tin Telegram · {report.from} đến {report.until} · Số liệu tại lúc lập bản tin</p>}
            <strong className="block">
              {report.cases.length > 0 && effortLabel(report.savedSeconds)}
            </strong>
            {frozen && <TimeBreakdown report={report}/>}
            <Coverage cases={report.cases} onSample={frozen ? undefined : setEditor}/>
            {!frozen && (
              <button type="button" className={button} onClick={() => setEditor("sample")}>
                Thêm mẫu trước khi dùng AI
              </button>
            )}
            <WorkCases report={report} verified={verified} missing="Chưa có số đo khi lập bản tin" onEdit={frozen ? undefined : setEditor} />
          </>
        )}
        {editor && (
          <form
            key={group ? [group.kind,group.locale,group.complexity].join("/") : String(editor)}
            className="grid gap-3 rounded-lg border p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void run(new FormData(e.currentTarget));
            }}
          >
            <strong className="break-all">
              {sample ? "Mẫu thủ công chưa dùng AI" : String(editor)}
            </strong>
            {sample && (
              <>
                <label>
                  Mã phiếu gốc (UUID)<input
                    className={field}
                    name="reference"
                    autoFocus={!!group}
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
                  Ngôn ngữ<select className={field} name="locale" defaultValue={group?.locale}>
                    {locales.map((l) => <option key={l}>{l}</option>)}
                  </select>
                </label>
              </>
            )}
            <label>
              Nghiệp vụ<select className={field} name="kind" defaultValue={group?.kind}>
                {Object.entries(kinds).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              Độ phức tạp<select className={field} name="level" defaultValue={group?.complexity}>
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

export function WorkCases({report,verified,missing,onEdit}:{
  report:z.infer<typeof schema>; verified?:Props["verified"]; missing:string; onEdit?:(id:string)=>void;
}) {
  return <>
  {report.cases.map((c) => (
    <div key={c.id} className="[overflow-wrap:anywhere] rounded-lg bg-white/5 p-3">
      <p>{verified?.[c.id] ? "AI · Tin "+verified[c.id] : "Nhân viên"} · {c.id} · {c.locale}</p>
      {c.previous && <p className="break-all">Tiếp nối phiếu {c.previous} · Chỉ trừ thời gian xử lý và sửa lại.</p>}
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
                    {c.previous ? "Mẫu tham khảo · " : ""}Trung vị {c.median} giây · {c.n} mẫu · Chênh lệch
                    {" "}
                    {c.saved} giây
                  </summary>
                  {c.samples.map(id => {
                    const sample = report.sampleEvidence?.[id];
                    return <div key={id} className="py-1">
                      {sample && <p>{sample.day} · {sample.seconds} giây</p>}
                      <p>{id}</p>
                    </div>;
                  })}
                </details>
              )
              : <p>Thiếu mẫu phù hợp</p>}
          </>
        )
        : !onEdit ? <p>{missing}</p> : (
          <button
            type="button"
            className={button}
            onClick={() => onEdit(c.id)}
          >
            Nhập thời gian thực làm
          </button>
        )}
    </div>
  ))}
  </>;
}
