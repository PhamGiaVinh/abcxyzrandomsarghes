import { useRef, useState, type ComponentProps } from "react";
import { Flag } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FEATURES } from "@/lib/featureFlags";
import { supabase } from "@/integrations/supabase/client";
import { waitForManualPlayerResponse } from "@/lib/floorManualPlayerIntent";
import { GroupMessageActions } from "./GroupPin";

type Props = Pick<ComponentProps<typeof GroupMessageActions>, "reply" | "pin"> & {
  actor: string;
  sender: string;
  space: "dm" | "group";
  thread?: string;
  message: string;
  pending?: boolean;
  deleted?: boolean;
};

const reasons = ["spam", "harassment", "fraud", "privacy", "other"] as const;
type Reason = typeof reasons[number];

export function MessageActions(props: Props) {
  const { actor, sender, thread, message, space, reply, pin } = props;
  if (!FEATURES.chatReports || !actor || !thread || !sender || sender === actor || props.pending || props.deleted) {
    return pin ? <GroupMessageActions reply={reply} pin={pin}/> : reply;
  }
  return <ReportAction key={JSON.stringify([actor, space, thread, message, sender])} {...props} />;
}

function ReportAction({ actor, space, thread, message, reply, pin }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [reason, select] = useState<Reason>();
  const [status, setStatus] = useState<"idle" | "sending" | "received" | "already_reported" | "failed">("idle");
  const locked = useRef(false);
  const done = status === "received" || status === "already_reported";

  async function submit() {
    if (locked.current || !reason || !thread || done) return;
    locked.current = true;
    setStatus("sending");
    try {
      const client = supabase as unknown as {
        rpc(name: string, args: Record<string, string>): PromiseLike<{data: unknown; error: unknown}>;
      };
      const { data, error } = await waitForManualPlayerResponse(Promise.resolve(client.rpc("report_chat_message_v1", {
        p_actor: actor, p_space: space, p_thread: thread, p_message: message, p_reason: reason,
      })));
      if (error || (data !== "received" && data !== "already_reported")) throw new Error("report_unconfirmed");
      setStatus(data);
    } catch {
      setStatus("failed");
    } finally {
      locked.current = false;
    }
  }

  const report = <button type="button" aria-label={t("chatReport.title")}
    className="grid size-11 shrink-0 self-center place-items-center rounded-full text-muted-foreground hover:bg-muted"
    onClick={() => setOpen(true)}><Flag className="size-4" aria-hidden /></button>;
  return <>
    <GroupMessageActions reply={reply} pin={pin} report={report}/>
    {open && <Dialog open onOpenChange={value => {
      if (!value && status === "idle") select(undefined);
      setOpen(value);
    }}>
      <DialogContent className="max-h-[90dvh] w-[calc(100vw-2rem)] max-w-md overflow-y-auto rounded-xl p-5 [overflow-wrap:anywhere]">
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>{t("chatReport.title")}</DialogTitle>
          <DialogDescription>{t("chatReport.note")}</DialogDescription>
        </DialogHeader>
        {done ? <p role="status" className="text-sm font-medium text-primary">{t("chatReport." + status)}</p> :
          <fieldset className="min-w-0 divide-y" disabled={status !== "idle"}>
            <legend className="mb-1 text-sm font-semibold">{t("chatReport.reason")}</legend>
            {reasons.map(value => <label key={value} className="flex min-h-11 cursor-pointer items-center gap-3 py-2 text-sm">
              <input type="radio" name="reason" className="size-4 shrink-0 accent-primary"
                checked={reason === value} onChange={() => select(value)}/>
              {t("chatReport." + value)}
            </label>)}
          </fieldset>}
        {status === "failed" && <p role="alert" className="text-sm">{t("chatReport.failed")}</p>}
        <div className="flex flex-wrap justify-end gap-2 [&>button]:h-auto [&>button]:min-h-11 [&>button]:whitespace-normal">
          <Button variant="outline" onClick={() => { if (status === "idle") select(undefined); setOpen(false); }}>{t("chatReport.close")}</Button>
          {!done && <Button disabled={!reason || status === "sending"} onClick={submit}>
            {t(status === "sending" ? "chatReport.sending" : "chatReport.submit")}
          </Button>}
        </div>
      </DialogContent>
    </Dialog>}
  </>;
}
