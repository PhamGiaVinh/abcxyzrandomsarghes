import { useMemo, useState, type RefObject } from "react";
import { Reply, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { FEATURES } from "@/lib/featureFlags";

type Row = {
  id: string;
  content: string | null;
  kind?: string;
  deleted_at?: string | null;
  attachment_url?: string | null;
  _optimistic?: boolean;
  reply_to_id?: string | null;
  reply_excerpt?: string;
};

// Only resolve IDs from this mounted conversation. No extra fetch, no
// cross-thread snippet cache, no attachment URI in the quote or journal.
export function useThreadReply(
  rows: readonly Row[], input: RefObject<HTMLElement>, history: RefObject<HTMLElement>,
  locked: boolean, pendingId?: string,
  work?: { enabled:boolean; onSelect:(id:string|null)=>void },
) {
  const { t } = useTranslation();
  const [selected, select] = useState<string | null>(null);
  const enabled = work ? work.enabled : FEATURES.chatReplies;
  const choose = work ? work.onSelect : select;
  const available = useMemo(() => new Map((enabled ? rows : [])
    .filter(m => !m._optimistic && !m.deleted_at)
    .map(m => [m.id, m])), [enabled, rows]);
  const id = pendingId ?? (enabled ? selected : null);

  function preview(messageId: string) {
    const m = available.get(messageId);
    if (!m) return t("chatReply.unavailable");
    if (m.kind === "image" || m.content?.startsWith("private-chat:") || (!m.content && m.attachment_url))
      return t("chatReply.attachment");
    return m.content?.trim().slice(0, 150) || t("chatReply.unavailable");
  }

  function action(m: Row, mine: boolean) {
    if (!enabled || m._optimistic || m.deleted_at) return null;
    return <button type="button" disabled={locked} aria-label={t("chatReply.reply")} aria-pressed={m.id === id}
      className={"grid size-10 shrink-0 self-center place-items-center rounded-full text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 " + (mine ? "order-first" : "")}
      onClick={() => { choose(m.id); input.current?.focus(); }}>
      <Reply className="size-4" aria-hidden/>
    </button>;
  }

  function quote(m: Row) {
    const parent = m.reply_to_id;
    if (!enabled || !parent) return null;
    const excerpt = work && !available.has(parent) && m.reply_excerpt ? m.reply_excerpt : preview(parent);
    return <button type="button" disabled={!available.has(parent)} aria-label={t("chatReply.original") + " · " + excerpt}
      className="mb-1 block w-full min-w-0 rounded-md border-s-2 border-current bg-black/15 px-2 py-1.5 text-start text-xs"
      onClick={() => {
        const row = Array.from(history.current?.querySelectorAll<HTMLElement>("[data-find-id]") ?? [])
          .find(el => el.dataset.findId === parent);
        if (!row) return;
        row.scrollIntoView({ block: "center", behavior: "instant" });
        row.tabIndex = -1;
        row.focus({ preventScroll: true });
      }}>
      <span className="block truncate font-semibold">{t("chatReply.original")}</span>
      <span className="line-clamp-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{excerpt}</span>
    </button>;
  }

  const composer = enabled && id && <div className="flex shrink-0 items-center gap-2 border-t border-border bg-card px-3 py-1.5">
    <div className="min-w-0 flex-1 border-s-2 border-primary ps-3" role="status">
      <div className="text-xs font-semibold text-primary">{t("chatReply.replying")}</div>
      <p className="truncate text-sm text-foreground">{preview(id)}</p>
    </div>
    <button type="button" className="grid size-11 place-items-center rounded-full hover:bg-muted" disabled={locked}
      aria-label={t("chatReply.cancel")} onClick={() => { choose(null); input.current?.focus(); }}><X className="size-4" aria-hidden/></button>
  </div>;

  return { action, quote, composer, clear: () => select(null), id };
}

export function replyFields(id?: string | null) {
  if (!id) return {};
  if (!FEATURES.chatReplies) throw new Error("reply_disabled");
  return { reply_to_id: id };
}
