import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { localTodayDate, addDays } from "@/lib/dealerApp/clock";
import { useDealerAvailability } from "@/hooks/dealer/useDealerAvailability";
import { useShiftTemplates } from "@/hooks/dealer/useShiftTemplates";

/**
 * Unified "Đăng ký lịch làm việc" — for a work date the dealer picks a desired SHIFT
 * (preferred + template), "rảnh mọi ca" (available), "xin nghỉ" (leave) or "báo bận"
 * (unavailable). Preferred/available → submitAvailability; leave/unavailable → requestLeave
 * (both on the planner layer → dealer_availability_requests, which the operator Shift Planner
 * reads). MOCK = toast only; LIVE wires the RPCs (owner-gated apply of 20260906000000).
 */
type Mode = "shift" | "available" | "leave" | "unavailable";

interface RequestProps {
  dealerId: string | undefined;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  initialDate?: string;
}

export function RequestShiftDialog(props: RequestProps) {
  if (!props.open) return null;
  return <RequestForm key={props.dealerId} {...props} />;
}

function RequestForm({ dealerId, open, onOpenChange, initialDate }: RequestProps) {
  const id = useId();
  const submitting = useRef(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const { t } = useTranslation();
  const today = localTodayDate();
  const defaultDate = initialDate ?? addDays(today, 1);
  const [date, setDate] = useState(defaultDate);
  const [mode, setMode] = useState<Mode>("shift");
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const { submitAvailability, requestLeave } = useDealerAvailability();
  const { templates, loading, failed, retry } = useShiftTemplates();
  const pending = submitAvailability.isPending || requestLeave.isPending;

  const missingTemplate = templateId !== null && !templates.some(tpl => tpl.id === templateId);
  const invalidTemplate = mode === "shift" && (loading || failed || missingTemplate);
  const invalidDate = !date || date < today;
  const submit = async () => {
    if (!dealerId || pending || submitting.current || invalidTemplate || !date || date < localTodayDate()) return;
    submitting.current = true;
    setUnconfirmed(false);
    const payload = { dealerId, workDate: date, note: note.trim() || null };
    try {
      if (mode === "shift" || mode === "available") {
        await submitAvailability.mutateAsync({ ...payload, kind: mode === "shift" ? "preferred" : "available",
          templateId: mode === "shift" ? templateId : null });
      } else {
        await requestLeave.mutateAsync({ ...payload, kind: mode });
      }
    } catch {
      setUnconfirmed(true);
      return;
    } finally {
      submitting.current = false;
    }
    onOpenChange(false);
  };

  const modes: { value: Mode; label: string }[] = [
    { value: "shift", label: t("dealer.shiftRequest.modeShift", "Ca cụ thể") },
    { value: "available", label: t("dealer.shiftRequest.modeAvailable", "Rảnh mọi ca") },
    { value: "leave", label: t("dealer.shiftRequest.modeLeave", "Xin nghỉ") },
    { value: "unavailable", label: t("dealer.shiftRequest.modeUnavailable", "Báo bận") },
  ];

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (submitting.current) return;
        onOpenChange(o);
      }}
    >
      <DialogContent className="w-[calc(100%-1.5rem)] max-w-sm max-h-[90dvh] overflow-y-auto rounded-2xl p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="px-5">{t("dealer.shiftRequest.title", "Đăng ký lịch làm việc")}</DialogTitle>
          <DialogDescription>
            {t("dealer.shiftRequest.subtitle", "Chọn ca mong muốn / báo rảnh / xin nghỉ — gửi cho quản lý CLB xếp lịch.")}
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={pending} className="min-w-0 space-y-3">
          <div className="space-y-1.5">
            <label htmlFor={id} className="text-[12px] text-muted-foreground">{t("dealer.shiftRequest.dateLabel", "Ngày")}</label>
            <input
              id={id} type="date" required
              value={date}
              min={today}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-md bg-background border border-border px-3 py-2 text-sm text-foreground"
            />
          </div>

          {invalidDate && <p role="alert" className="text-sm">{t("dealer.shiftRequest.dateError")}</p>}
          <div className="grid grid-cols-2 gap-1 bg-card border border-border rounded-xl p-1">
            {modes.map((m) => (
              <ModeBtn key={m.value} active={mode === m.value} onClick={() => setMode(m.value)} label={m.label} />
            ))}
          </div>

          {mode === "shift" && (
            <div className="space-y-1.5">
              <label className="text-[12px] text-muted-foreground">{t("dealer.shiftRequest.shiftLabel", "Chọn ca")}</label>
              {failed || (missingTemplate && !loading) ? (
                <div className="text-sm">
                  <p role="alert">{t("dealer.shiftRequest.readError")}</p>
                  <button type="button" className="min-h-11 underline" disabled={loading}
                    onClick={() => { setTemplateId(null); void retry(); }}>{t("common.retry")}</button>
                </div>
              ) : loading ? <p role="status">{t("common.loading")}</p> : templates.length === 0 ? (
                <p className="text-[12px] text-muted-foreground">
                  {t("dealer.shiftRequest.noTemplates", "Chưa có mẫu ca — bạn vẫn gửi được (quản lý sẽ xếp ca phù hợp).")}
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-1.5">
                  {templates.map((tpl) => (
                    <button
                      key={tpl.id} aria-pressed={templateId === tpl.id}
                      type="button"
                      onClick={() => setTemplateId(templateId === tpl.id ? null : tpl.id)}
                      className={cn(
                        "min-h-11 break-words rounded-lg border px-1 py-1.5 text-[11px] font-bold transition-colors",
                        templateId === tpl.id ? "bg-primary/15 text-primary border-primary/40" : "border-border text-muted-foreground",
                      )}
                    >
                      {tpl.timeLabel}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor={id + "-note"} className="text-[12px] text-muted-foreground">{t("dealer.shiftRequest.noteLabel", "Ghi chú (tuỳ chọn)")}</label>
            <Textarea id={id + "-note"}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder={t("dealer.shiftRequest.notePlaceholder", "Ví dụ: tuần sau muốn ca sớm…")}
            />
          </div>
        </fieldset>
        {unconfirmed && <p role="alert" className="text-sm">{t("dealer.shiftRequest.unconfirmed")}</p>}

        <DialogFooter>
          <Button
            onClick={submit}
            disabled={!dealerId || pending || invalidTemplate || invalidDate}
            className="min-h-11 h-auto whitespace-normal gradient-neon text-primary-foreground border-0 font-bold w-full"
          >
            {t("dealer.shiftRequest.submit", "Gửi yêu cầu")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ModeBtn({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      aria-pressed={active}
      onClick={onClick}
      type="button"
      className={cn(
        "min-h-11 py-2 rounded-lg text-[13px] font-bold transition-colors",
        active ? "bg-primary/15 text-primary border border-primary/35" : "text-muted-foreground",
      )}
    >
      {label}
    </button>
  );
}
