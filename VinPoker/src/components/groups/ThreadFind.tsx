import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";

type Props = {
  paging?: { more: boolean; busy: boolean; failed: boolean; load: () => Promise<void> };
  history: RefObject<HTMLDivElement>;
  messages: readonly { id: string; content?: string | null; kind?: string }[];
};

const fold = (value: string) => value.toLowerCase().normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").normalize("NFC");
const control = "grid size-11 shrink-0 place-items-center rounded-full hover:bg-muted disabled:opacity-40";

function findRow(history: Props["history"], id: string) {
  return Array.from(history.current?.querySelectorAll<HTMLElement>("[data-find-id]") ?? [])
      .find(el => el.dataset.findId === id);
}

export function ThreadFind({ history, messages, paging }: Props) {
  const { t } = useTranslation();
  const [term, setTerm] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [scan, setScan] = useState<{ before: string; remaining: number; ready: boolean } | null>(null);
  const [notice, setNotice] = useState<"" | "retry" | "end" | "continue">("");
  const request = useRef(0);
  const toggle = useRef<HTMLButtonElement>(null);
  const query = fold(term?.trim() ?? "");
  const matches = useMemo(() => query ? messages
    .filter(m => m.kind !== "image" && m.content && fold(m.content).includes(query))
    .map(m => m.id).reverse() : [], [messages, query]);
  const position = target ? matches.indexOf(target) : -1;
  const active = position < 0 ? null : target;

  useLayoutEffect(() => {
    if (!active) return;
    // Scope DOM lookup to the current history. Do not scroll on incoming messages.
    const row = findRow(history, active);
    if (!row) return;
    row.dataset.found = "";
    return () => { delete row.dataset.found; };
  }, [active, history]);

  useLayoutEffect(() => () => { request.current++; }, []);

  function cancelScan() {
    request.current++;
    setScan(null);
    setNotice("");
  }

  // Only continue after the previous page has committed. A stale completion
  // must never move a new search, even when the two queries are identical.
  function fetchPage(remaining: number) {
    if (!paging?.more || paging.busy || !messages.length) return;
    const id = ++request.current;
    const before = messages[0].id;
    setNotice("");
    setScan({ before, remaining, ready: false });
    void paging.load().then(() => {
      // Cached reads may resolve before the parent commits its prepended rows.
      requestAnimationFrame(() => {
        if (request.current === id) setScan({ before, remaining, ready: true });
      });
    }, () => {
      if (request.current === id) {
        setScan(null);
        setNotice("retry");
      }
    });
  }

  useEffect(() => {
    if (!scan?.ready || paging?.busy) return;
    const boundary = messages.findIndex(m => m.id === scan.before);
    setScan(null);
    if (boundary < 0 || (boundary === 0 && (paging?.more || paging?.failed))) {
      setNotice("retry");
      return;
    }
    const older = new Set(messages.slice(0, boundary).map(m => m.id));
    const match = matches.find(id => older.has(id));
    if (match) {
      const row = findRow(history, match);
      if (!row) return;
      setTarget(match);
      row.scrollIntoView({ block: "center", behavior: "instant" });
    } else if (!paging?.more) setNotice("end");
    else if (scan.remaining <= 1) setNotice("continue");
    else fetchPage(scan.remaining - 1);
  }, [scan, paging, messages, matches, history]);

  const canExtend = !!(query && paging?.more && messages.length && position === matches.length - 1);
  function jump(step: number) {
    if (scan || paging?.busy) return;
    cancelScan();
    if (step > 0 && canExtend) {
      // Bound work on mobile. Keep the cursor so another tap can continue.
      fetchPage(10);
      return;
    }
    if (!matches.length) return;
    const index = position < 0 ? (step > 0 ? 0 : matches.length - 1)
      : (position + step + matches.length) % matches.length;
    const next = matches[index];
    const row = findRow(history, next);
    if (!row) return;
    setTarget(next);
    row.scrollIntoView({ block: "center", behavior: "instant" });
  }

  function close() {
    cancelScan();
    setTerm(null);
    setTarget(null);
    requestAnimationFrame(() => toggle.current?.focus());
  }

  return <>
    <button ref={toggle} type="button" className={control + " ml-auto"} aria-label={t("threadFind.open")}
      aria-expanded={term !== null} onClick={() => setTerm("")}><Search size={20}/></button>
    {term !== null && <div data-thread-find role="search" className="absolute inset-0 z-10 flex items-center bg-card px-1">
      <input autoFocus type="search" autoComplete="off" value={term}
        className="min-w-0 flex-1 rounded-full bg-muted px-3 py-2 text-base"
        aria-label={t("threadFind.loaded")} placeholder={t("threadFind.loaded")}
        onChange={event => { cancelScan(); setTerm(event.target.value); setTarget(null); }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") { event.preventDefault(); close(); }
          if (event.key === "Enter") { event.preventDefault(); jump(event.shiftKey ? -1 : 1); }
        }}/>
      {(scan || notice || canExtend) && <div role="status" className="absolute inset-x-0 top-full flex min-h-11 items-center justify-center gap-2 border-y bg-card px-2 text-sm shadow-sm">
        {scan ? <>{t("threadFind.scanning")}<button type="button" className="min-h-11 px-2 font-semibold underline" onClick={cancelScan}>{t("threadFind.stop")}</button></>
          : canExtend ? <button type="button" disabled={paging?.busy} className="min-h-11 underline" onClick={() => jump(1)}>{t("threadFind." + (notice || "extend"))}</button>
          : t("threadFind.end")}
      </div>}
      <output className="px-1 text-xs tabular-nums">{query && (position < 0 ? matches.length : (position + 1) + "/" + matches.length)}</output>
      <button type="button" className={control} aria-label={t(canExtend ? "threadFind.extend" : "threadFind.older")} disabled={!!scan || !!paging?.busy || (!matches.length && !canExtend)} onClick={() => jump(1)}><ChevronUp/></button>
      <button type="button" className={control} aria-label={t("threadFind.newer")} disabled={!!scan || !!paging?.busy || !matches.length} onClick={() => jump(-1)}><ChevronDown/></button>
      <button type="button" className={control} aria-label={t("threadFind.close")} onClick={close}><X/></button>
    </div>}
  </>;
}
