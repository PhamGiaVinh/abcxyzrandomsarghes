import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Bookmark } from "lucide-react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";

type Space = "dm" | "group" | "booking";
type Marks = ReturnType<typeof useInboxReminders>;

// Mounted inside the account + session keyed inbox. No message data or local storage.
export function useInboxReminders(actor?: string) {
  const [keys, setKeys] = useState<Set<string>>();
  const [only, setOnly] = useState<Space>();
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const writing = useRef(false);
  const revision = useRef(0);
  const sync = useCallback(async (change?: { p_space: Space; p_thread: string; p_mark: boolean }) => {
    if (!actor || writing.current) return;
    const request = ++revision.current;
    if (change) {
      writing.current = true;
      setSaving(true);
    }
    try {
      const { data, error }: { data: unknown; error: unknown } = await supabase.rpc("chat_reminders_v1" as never, { p_actor: actor, ...change } as never);
      if (error || !Array.isArray(data) || !data.every(k => typeof k === "string")) throw new Error();
      if (request === revision.current) {
        setKeys(new Set<string>(data));
        setFailed(false);
      }
    } catch {
      if (request === revision.current) {
        setFailed(true);
        setOnly(undefined);
        setKeys(undefined);
      }
    } finally {
      if (change && request === revision.current) {
        writing.current = false;
        setSaving(false);
      }
    }
  }, [actor]);

  useEffect(() => {
    if (!actor) return;
    const refresh = () => { if (!document.hidden) void sync(); };
    refresh();
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      revision.current++;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [actor, sync]);

  const has = (space: Space, id: string) => !!keys?.has(space + ":" + id);
  return {
    enabled: !!actor, ready: !!keys, failed, saving, has, only, sync,
    toggle: (space: Space) => setOnly(previous => previous === space ? undefined : space),
    visible: (space: Space, id: string) => only !== space || has(space, id),
  };
}

export function ReminderFilter({ marks, space, items }: {
  marks?: Marks; space: Space; items: { id: string }[];
}) {
  const { t } = useTranslation();
  if (!marks?.enabled) return null;
  if (marks.failed) return <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
    {t("reminders.error")}
    <button type="button" className="min-h-11 underline" onClick={() => void marks.sync()}>{t("chatInbox.retry")}</button>
  </div>;
  const count = items.filter(item => marks.has(space, item.id)).length;
  const active = marks.only === space;
  if (!count && !active) return null;
  return <div className="flex flex-wrap items-center gap-2">
    <button type="button" aria-pressed={active} onClick={() => marks.toggle(space)}
      className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[#b88a52]/50 px-3 text-sm aria-pressed:bg-[#780b1c] aria-pressed:text-white">
      <Bookmark aria-hidden className="size-4 shrink-0 fill-current" />
      <span>{t("reminders.only")} · {count}</span>
    </button>
    {!count && <span role="status" className="text-sm text-muted-foreground">{t("reminders.empty")}</span>}
  </div>;
}

export function ReminderRow({ marks, space, id, label, children }: {
  marks?: Marks; space: Space; id: string; label: string; children: ReactNode;
}) {
  const { t } = useTranslation();
  if (!marks?.enabled) return <>{children}</>;
  const active = marks.has(space, id);
  const action = t(active ? "reminders.clear" : "reminders.mark");
  return <div className="grid grid-cols-[minmax(0,1fr)_44px] items-center">
    {children}
    {marks.ready && <button type="button" aria-pressed={active} aria-label={action + " · " + label}
      title={action} disabled={marks.saving}
      onClick={() => void marks.sync({ p_space: space, p_thread: id, p_mark: !active })}
      className="grid size-11 place-items-center rounded-full text-muted-foreground hover:bg-muted aria-pressed:text-[#94152a] dark:aria-pressed:text-[#f4ca82] disabled:opacity-60">
      <Bookmark aria-hidden className="size-5" fill={active ? "currentColor" : "none"} />
    </button>}
  </div>;
}
