import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";

type Props = {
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

export function ThreadFind({ history, messages }: Props) {
  const { t } = useTranslation();
  const [term, setTerm] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);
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

  function jump(step: number) {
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
        onChange={event => { setTerm(event.target.value); setTarget(null); }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") { event.preventDefault(); close(); }
          if (event.key === "Enter") { event.preventDefault(); jump(event.shiftKey ? -1 : 1); }
        }}/>
      <output className="px-1 text-xs tabular-nums">{query && (position < 0 ? matches.length : (position + 1) + "/" + matches.length)}</output>
      <button type="button" className={control} aria-label={t("threadFind.older")} disabled={!matches.length} onClick={() => jump(1)}><ChevronUp/></button>
      <button type="button" className={control} aria-label={t("threadFind.newer")} disabled={!matches.length} onClick={() => jump(-1)}><ChevronDown/></button>
      <button type="button" className={control} aria-label={t("threadFind.close")} onClick={close}><X/></button>
    </div>}
  </>;
}
