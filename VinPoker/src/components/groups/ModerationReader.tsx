import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ShieldCheck } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { waitForManualPlayerResponse } from "@/lib/floorManualPlayerIntent";

const report = z.object({
  receipt: z.string().uuid(),
  reported_at: z.string().datetime({ offset: true }),
  space: z.enum(["dm", "group"]),
  message: z.string().uuid(),
  reported_user: z.string().uuid(),
  reason: z.enum(["spam", "harassment", "fraud", "privacy", "other"]),
}).strict();
const page = z.array(report).max(30);
type Row = z.infer<typeof report>;
const client = supabase as unknown as {
  rpc(name: string, args: Record<string, string | null>): PromiseLike<{
    data: unknown; error: { code?: string } | null;
  }>;
};

export function ModerationReader({ actor }: { actor: string }) {
  return <Reader key={actor} actor={actor}/>;
}

function Reader({ actor }: { actor: string }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [cursor, setCursor] = useState<Row>();
  const [status, setStatus] = useState<"loading" | "failed" | "empty" | "denied" | "ready">("loading");
  const denied = status === "denied";
  const generation = useRef(0);

  useEffect(() => {
    if (!open || denied) return;
    let connected = navigator.onLine;
    let busy = false;
    function clear() {
      generation.current++;
      busy = false;
      setRows([]);
      setStatus("failed");
    }
    async function refresh() {
      if (!connected || document.hidden) return clear();
      if (busy) return;
      busy = true;
      const id = ++generation.current;
      try {
        const { data, error } = await waitForManualPlayerResponse(client.rpc("chat_report_page_v1", {
          p_actor: actor, p_before: cursor?.reported_at ?? null, p_receipt: cursor?.receipt ?? null,
        }));
        if (id !== generation.current) return;
        if (error) {
          setRows([]);
          if (error.code === "42501") {
            setCursor(undefined);
            setStatus("denied");
          } else {
            setStatus("failed");
          }
          return;
        }
        const result = page.parse(data);
        setRows(result);
        setStatus(result.length ? "ready" : "empty");
      } catch {
        if (id === generation.current) clear();
      } finally {
        if (id === generation.current) busy = false;
      }
    }
    function offline() { connected = false; clear(); }
    function online() { connected = true; void refresh(); }
    void refresh();
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      generation.current++;
      window.clearInterval(timer);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [open, actor, cursor, denied]);

  function navigate(next?: Row) {
    setRows([]);
    setStatus("loading");
    setCursor(next);
  }

  return <>
    <Button type="button" variant="outline" onClick={() => setOpen(true)}>
      <ShieldCheck className="mr-2 size-4"/>{t("moderation.title")}
    </Button>
    <Dialog open={open} onOpenChange={value => { setOpen(value); navigate(); }}>
      <DialogContent className="flex max-h-[88dvh] w-[94vw] flex-col gap-3 overflow-y-auto">
        <DialogHeader className="pr-6">
          <DialogTitle>{t("moderation.title")}</DialogTitle>
          <DialogDescription>{t("moderation.note")}</DialogDescription>
        </DialogHeader>
        {status !== "ready" && <p role="status">{t("moderation." + status)}</p>}
        <ol className="min-w-0 divide-y">
          {rows.map(row => <li key={row.receipt} className="space-y-2 py-4 text-sm">
            <div className="flex flex-wrap justify-between gap-1">
              <strong>{t("chatReport." + row.reason)} · {t("moderation." + row.space)}</strong>
              <time dateTime={row.reported_at} className="text-muted-foreground">
                {new Date(row.reported_at).toLocaleString(i18n?.language)}
              </time>
            </div>
            <dl className="grid gap-1 text-xs">
              {(["reported_user", "message", "receipt"] as const).map(field =>
                <div key={field}>
                  <dt className="text-muted-foreground">{t("moderation." + field)}</dt>
                  <dd className="select-all break-all font-mono">{row[field]}</dd>
                </div>)}
            </dl>
          </li>)}
        </ol>
        <div className="flex flex-wrap justify-end gap-2">
          {denied && <Button variant="outline" onClick={() => navigate()}>{t("moderator.reload")}</Button>}
          {cursor && <Button variant="outline" onClick={() => navigate()}>{t("moderation.latest")}</Button>}
          {rows.length === 30 && <Button onClick={() => navigate(rows[29])}>{t("moderation.more")}</Button>}
          <Button variant="secondary" onClick={() => { setOpen(false); navigate(); }}>{t("chatReport.close")}</Button>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}
