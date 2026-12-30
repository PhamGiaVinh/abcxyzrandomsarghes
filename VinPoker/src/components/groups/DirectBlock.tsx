import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Ban, ShieldCheck } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FEATURES } from "@/lib/featureFlags";
import { supabase } from "@/integrations/supabase/client";
import { waitForManualPlayerResponse } from "@/lib/floorManualPlayerIntent";

type Choice = { blocked: boolean; revision: number };
type Status = { scope: string; choice?: Choice; failed?: boolean };
type Client = { rpc(name: string, args: Record<string, unknown>): PromiseLike<{data: unknown; error: unknown}> };

export function useDirectBlock(actor: string | undefined, chat: string | null, sending: boolean) {
  const { t } = useTranslation();
  const scope = FEATURES.directBlock && actor && chat ? JSON.stringify([actor, chat]) : "";
  const [status, setStatus] = useState<Status>();
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const sequence = useRef(0);
  const writing = useRef(false);
  const current = status?.scope === scope ? status : undefined;
  const choice = current?.choice;

  const request = async (previous?: Choice) => {
    if (!scope || writing.current) return;
    const id = ++sequence.current;
    const args = { p_actor: actor, p_chat: chat };
    writing.current = !!previous;
    setSaving(!!previous);
    setConfirm("");
    setStatus({ scope });
    try {
      const client = supabase as unknown as Client;
      const { data, error } = await waitForManualPlayerResponse(Promise.resolve(previous
        ? client.rpc("set_direct_block_v1", { ...args, p_blocked: !previous.blocked, p_revision: previous.revision })
        : client.rpc("direct_block_v1", args)));
      const value = data as Choice | null;
      if (error || typeof value?.blocked !== "boolean" || !Number.isSafeInteger(value.revision)
          || value.revision < 0 || (previous && (value.blocked === previous.blocked || value.revision <= previous.revision))) {
        throw new Error("direct_block_unconfirmed");
      }
      if (sequence.current === id) setStatus({ scope, choice: value });
    } catch {
      if (sequence.current === id) setStatus({ scope, failed: true });
    } finally {
      if (sequence.current === id) {
        writing.current = false;
        setSaving(false);
      }
    }
  };

  useEffect(() => {
    if (!scope) return;
    const refresh = () => { if (document.visibilityState === "visible") void request(); };
    void request();
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      sequence.current++;
      writing.current = false;
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [scope]);

  const locked = !!scope && (!choice || choice.blocked || saving);
  const label = t(choice?.blocked ? "directBlock.unblock" : "directBlock.block");
  const Icon = choice?.blocked ? ShieldCheck : Ban;
  const control = !scope ? null : (
    <div className="flex flex-wrap items-center justify-end gap-x-3 border-b px-3 text-sm [overflow-wrap:anywhere]">
      {current?.failed ? <button type="button" className="min-h-11 text-destructive" onClick={() => void request()}>
        {t("directBlock.retry")}
      </button> : !choice ? <span role="status" className="py-3">{t("directBlock.loading")}</span> : <>
        {choice.blocked && <span role="status" className="mr-auto font-medium">{t("directBlock.paused")}</span>}
        <button type="button" className="flex min-h-11 items-center gap-2 text-muted-foreground hover:text-foreground"
          disabled={sending} onClick={() => setConfirm(scope)}>
          <Icon className="size-4 shrink-0" aria-hidden />{label}
        </button>
        {confirm === scope && <Dialog open onOpenChange={() => setConfirm("")}>
          <DialogContent className="max-h-[90dvh] w-[calc(100vw-2rem)] max-w-sm overflow-y-auto rounded-xl">
            <DialogHeader className="pr-6">
              <DialogTitle>{label}</DialogTitle>
              <DialogDescription>{t(choice.blocked ? "directBlock.resume" : "directBlock.note")}</DialogDescription>
            </DialogHeader>
            <button type="button" className="min-h-11 rounded-lg bg-primary px-3 py-2 font-semibold text-primary-foreground"
              disabled={sending} onClick={() => void request(choice)}>{t("directBlock.confirm")}</button>
            <button type="button" className="min-h-11" onClick={() => setConfirm("")}>{t("directBlock.cancel")}</button>
          </DialogContent>
        </Dialog>}
      </>}
    </div>
  );
  return { locked, control };
}
