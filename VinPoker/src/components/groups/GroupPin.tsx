import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { type ReactElement, cloneElement, useCallback, useEffect, useRef, useState } from "react";
import { Ellipsis, Pin, PinOff } from "lucide-react";
import { z } from "zod";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FEATURES } from "@/lib/featureFlags";
import { supabase } from "@/integrations/supabase/client";

const uuid = z.string().uuid();
const schema = z.object({
  actor: uuid, room: uuid, revision: uuid.nullable(), message: uuid.nullable(),
  content: z.string().max(2000).nullable(),
});
type Snapshot = z.infer<typeof schema>;
type Candidate = { group_id: string; id: string; content: string | null; deleted_at?: string | null; _optimistic?: boolean };
type Mode = { type: "show" | "remove" } | { type: "pin"; row: Candidate };

export function useGroupPin(actor: string | undefined, room: string | undefined, creator: boolean, revoke: () => void) {
  const { t } = useTranslation();
  const enabled = !!(FEATURES.chatGroupPin && actor && room);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [failed, setFailed] = useState(false);
  const [changed, setChanged] = useState(false);
  const [writing, setWriting] = useState(false);
  const saving = useRef(false);
  const active = useRef<AbortController | null>(null);
  const onRevoke = useRef(revoke);
  onRevoke.current = revoke;
  const pin = enabled && snapshot?.actor === actor && snapshot?.room === room ? snapshot : null;

  const refresh = useCallback(async (invalidate = false) => {
    if (!enabled || (active.current && !invalidate)) return;
    if (invalidate) {
      active.current?.abort();
      setSnapshot(null);
      setMode(null);
      saving.current = false;
      setWriting(false);
    }
    const request = new AbortController();
    active.current = request;
    const timer = setTimeout(() => request.abort(), 12000);
    try {
      const { data, error } = await supabase.rpc("read_group_pin_v1" as never, { p_group: room } as never)
        .abortSignal(request.signal);
      if (request !== active.current) return;
      if (error || request.signal.aborted) throw new Error("pin_read");
      if (data === null) {
        setSnapshot(null);
        setMode(null);
        onRevoke.current();
        return;
      }
      const result = schema.parse(data);
      if (result.actor !== actor || result.room !== room || (result.message && !result.revision))
        throw new Error("pin_scope");
      setSnapshot(result);
      setFailed(false);
    } catch {
      if (request === active.current) {
        setSnapshot(null);
        setMode(null);
        setFailed(true);
      }
    } finally {
      clearTimeout(timer);
      if (active.current === request) active.current = null;
    }
  }, [actor, room, enabled]);

  useEffect(() => {
    if (!enabled) return;
    setChanged(false);
    void refresh(true);
    const resume = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const interval = setInterval(resume, 30000);
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      clearInterval(interval);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
      active.current?.abort();
      active.current = null;
    };
  }, [enabled, refresh]);

  // Do not replace a newer pin with a selection confirmed against an older revision.
  const expected = useRef<string | null>(null);
  function open(next: Mode) {
    if (!pin || writing) return;
    expected.current = pin.revision;
    setChanged(false);
    setMode(next);
  }

  async function submit() {
    if (!pin || !mode || mode.type === "show" || !creator || saving.current) return;
    if (expected.current !== pin.revision) {
      setChanged(true);
      setMode(null);
      return;
    }
    active.current?.abort();
    const request = new AbortController();
    active.current = request;
    saving.current = true;
    setWriting(true);
    setMode(null);
    const timer = setTimeout(() => request.abort(), 12000);
    try {
      const { data, error } = await supabase.rpc("set_group_pin_v1" as never, {
        p_group: room, p_message: mode.type === "pin" ? mode.row.id : null, p_expected: pin.revision,
      } as never).abortSignal(request.signal);
      if (request !== active.current) return;
      if (error || request.signal.aborted || typeof data !== "boolean") throw new Error("pin_write");
      setChanged(!data);
      void refresh(true);
    } catch {
      if (request === active.current) {
        setSnapshot(null);
        setFailed(true);
        saving.current = false;
        setWriting(false);
      }
    } finally {
      clearTimeout(timer);
      if (request === active.current) active.current = null;
    }
  }

  function label(content: string | null) {
    return !content?.trim() || content.startsWith("private-chat:") ? t("chatReply.attachment") : content;
  }

  function action(row: Candidate) {
    if (!pin || !creator || row.group_id !== room || row.deleted_at || row._optimistic || row.id === pin.message) return null;
    return <button type="button" className="grid size-10 place-items-center rounded-full text-muted-foreground hover:bg-muted"
      disabled={writing} aria-label={t("groupPin.pin")} onClick={() => open({type:"pin", row})}>
      <Pin aria-hidden className="size-4" />
    </button>;
  }

  const confirm = mode?.type === "remove" ? "groupPin.remove" : pin?.message ? "groupPin.replace" : "groupPin.pin";
  const banner = enabled && <>
    {failed && <button type="button" className="min-h-11 text-sm underline" onClick={() => void refresh(true)}>{t("groupPin.retry")}</button>}
    {changed && <p role="status" className="px-3 py-1 text-xs">{t("groupPin.changed")}</p>}
    {pin?.message && <div className="flex shrink-0 items-center gap-2 border-b border-border bg-card px-3 py-1">
      <Pin aria-hidden className="size-4 shrink-0 text-primary" />
      <button type="button" className="min-h-11 min-w-0 flex-1 text-left" onClick={() => open({type:"show"})}>
        <span className="block text-xs font-semibold text-primary">{t("groupPin.title")}</span>
        <span className="block truncate text-sm">{label(pin.content)}</span>
      </button>
      {creator && <Button variant="ghost" className="size-11 shrink-0" disabled={writing}
        aria-label={t("groupPin.remove")} onClick={() => open({type:"remove"})}><PinOff className="size-4" /></Button>}
    </div>}
    {pin && mode && (mode.type === "show" ? pin.message : creator) &&
      <Dialog open onOpenChange={value => { if (!value) setMode(null); }}>
        <DialogContent aria-describedby={undefined} className="w-[calc(100%-2rem)] rounded-xl">
          <DialogHeader><DialogTitle>{t("groupPin.title")}</DialogTitle></DialogHeader>
          <p className="max-h-[50dvh] overflow-auto whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">
            {label(mode.type === "pin" ? mode.row.content : pin.content)}
          </p>
          {mode.type !== "show" && <Button onClick={submit} disabled={writing}>{t(confirm)}</Button>}
        </DialogContent>
      </Dialog>}
  </>;
  return { banner, action, invalidate: () => void refresh(true) };
}

type Action = ReactElement<React.ButtonHTMLAttributes<HTMLButtonElement>>;

export function GroupMessageActions({ reply, pin, report }: { reply: Action | null; pin?: Action | null; report?: Action }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const choosing = useRef(false);
  if (!reply && !pin) return report ?? null;
  if (!reply && !report) return pin ?? null;
  if (!pin && !report) return reply;
  function item(action: Action, text: string) {
    return cloneElement(action, {
      className: "flex min-h-11 w-full items-center gap-2 rounded px-3 text-left text-sm hover:bg-muted disabled:opacity-50",
      onClick: event => {
        choosing.current = true;
        setOpen(false);
        action.props.onClick?.(event);
      },
    }, action.props.children, text);
  }
  return <Popover open={open} onOpenChange={value => { choosing.current = false; setOpen(value); }}>
    <PopoverTrigger asChild>
      <button type="button" aria-label={[reply && t("chatReply.reply"), pin && t("groupPin.pin"), report && t("chatReport.title")].filter(Boolean).join(" · ")}
        className="grid size-10 shrink-0 self-center place-items-center rounded-full text-muted-foreground hover:bg-muted">
        <Ellipsis className="size-4" aria-hidden />
      </button>
    </PopoverTrigger>
    <PopoverContent className="w-fit max-w-[85vw] p-1"
      onCloseAutoFocus={event => { if (choosing.current) event.preventDefault(); }}>
      {reply && item(reply, t("chatReply.reply"))}
      {pin && item(pin, t("groupPin.pin"))}
      {report && item(report, t("chatReport.title"))}
    </PopoverContent>
  </Popover>;
}
