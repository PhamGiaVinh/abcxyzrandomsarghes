import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { waitForManualPlayerResponse } from "@/lib/floorManualPlayerIntent";

type Props = { actor: string; admin: string; name?: string };
const access = z.object({ enabled: z.boolean(), revision: z.string().uuid() }).strict();
const client = supabase as unknown as {
  rpc(name: string, args: Record<string, string | boolean>): PromiseLike<{
    data: unknown; error: { code?: string } | null;
  }>;
};

export function ModeratorControl(props: Props) {
  if (!props.actor || !props.admin || props.actor === props.admin) return null;
  return <Control key={props.actor + ":" + props.admin} {...props}/>;
}

function Control({ actor, admin, name }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState<z.infer<typeof access>>();
  const [status, setStatus] = useState<"loading" | "saving" | "changed" | "unknown" | "saved" | "ready">("loading");
  const generation = useRef(0);
  const locked = useRef(false);

  async function request(write: boolean) {
    if (locked.current || (write && (!current || status !== "ready"))) return;
    locked.current = true;
    const id = ++generation.current;
    setStatus(write ? "saving" : "loading");
    setCurrent(undefined);
    try {
      const args = { p_actor: actor, p_admin: admin };
      const { data, error } = await waitForManualPlayerResponse(write && current
        ? client.rpc("set_chat_moderator_v2", { ...args, p_enabled: !current.enabled, p_revision: current.revision })
        : client.rpc("moderator_access_v2", args));
      if (id !== generation.current) return;
      if (error) {
        setStatus(error.code === "PT409" ? "changed" : "unknown");
        return;
      }
      const result = access.parse(data);
      if (write && (result.enabled === current?.enabled || result.revision === current?.revision)) {
        setStatus("unknown");
        return;
      }
      setCurrent(result);
      setStatus(write ? "saved" : "ready");
    } catch {
      if (id === generation.current) setStatus("unknown");
    } finally {
      if (id === generation.current) locked.current = false;
    }
  }

  function close() {
    generation.current++;
    locked.current = false;
    setOpen(false);
    setCurrent(undefined);
  }

  return <>
    <Button size="sm" variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal" onClick={() => { setOpen(true); void request(false); }}>
      {t("moderator.title")}
    </Button>
    <Dialog open={open} onOpenChange={value => { if (!value) close(); }}>
      <DialogContent className="max-h-[88dvh] w-[94vw] grid-cols-1 overflow-y-auto [overflow-wrap:anywhere]">
        <DialogHeader className="pr-6">
          <DialogTitle>{t("moderator.title")}</DialogTitle>
          <DialogDescription>{t("moderator.note")}</DialogDescription>
        </DialogHeader>
        <div className="min-w-0 break-words rounded-xl border p-3">
          <strong>{name}</strong>
          <p className="break-all font-mono text-xs text-muted-foreground">{admin}</p>
          {current && <p className="mt-2">{t(current.enabled ? "moderator.on" : "moderator.off")}</p>}
        </div>
        {status !== "ready" && <p role="status">{t("moderator." + status)}</p>}
        <div className="flex flex-wrap justify-end gap-2 [&>button]:h-auto [&>button]:min-h-11 [&>button]:max-w-full [&>button]:whitespace-normal">
          <Button variant="outline" onClick={close}>{t("chatReport.close")}</Button>
          {status === "ready" && current &&
            <Button variant={current.enabled ? "destructive" : "default"} onClick={() => void request(true)}>
              {t(current.enabled ? "moderator.revoke" : "moderator.grant")}
            </Button>}
          {(status === "unknown" || status === "changed") &&
            <Button onClick={() => void request(false)}>{t("moderator.reload")}</Button>}
        </div>
      </DialogContent>
    </Dialog>
  </>;
}
