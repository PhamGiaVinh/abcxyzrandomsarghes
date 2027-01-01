import { useTranslation } from "react-i18next";
import { useState } from "react";
import { ShieldCheck, ShieldOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PT_WAGE_POLICY_REASON_LIMIT } from "@/lib/dealerPtWagePolicyControl";

interface Props {
  futureClubEnabled: boolean;
  loading?: boolean;
  onApply: (enabled: boolean, reason: string) => Promise<void>;
}

/** Server-authoritative all-club policy intent. Only the parent decides when
 * this control is rendered after the privileged read RPC succeeds. */
export default function DealerPtWageGlobalPolicyControl({
  futureClubEnabled,
  loading = false,
  onApply,
}: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [saving, setSaving] = useState(false);
  const nextEnabled = !futureClubEnabled;

  const openDialog = () => {
    setReason("");
    setAcknowledged(false);
    setOpen(true);
  };

  const submit = async () => {
    if (!acknowledged || !reason.trim() || saving) return;
    setSaving(true);
    try {
      await onApply(nextEnabled, reason);
      setOpen(false);
      setReason("");
      setAcknowledged(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button
        size="sm"
        variant={futureClubEnabled ? "outline" : "default"}
        className="h-auto min-h-11 whitespace-normal text-sm"
        onClick={openDialog}
        disabled={loading || saving}
      >
        {futureClubEnabled
          ? <ShieldOff className="w-3.5 h-3.5 mr-1" />
          : <ShieldCheck className="w-3.5 h-3.5 mr-1" />}
        {futureClubEnabled ? t("ptWage.offAll") : t("ptWage.onAll")}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md max-h-[90dvh] overflow-y-auto [overflow-wrap:anywhere]">
          <DialogHeader>
            <DialogTitle className="px-5 leading-snug sm:pl-0">
              {nextEnabled ? t("ptWage.onAllTitle") : t("ptWage.offAllTitle")}
            </DialogTitle>
            <DialogDescription>
              {nextEnabled
                ? t("ptWage.onAllBody")
                : t("ptWage.offAllBody")}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div>
              <Label htmlFor="pt-wage-global-policy-reason" className="text-xs text-foreground/80">{t("ptWage.reason")}</Label>
              <Textarea
                id="pt-wage-global-policy-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={PT_WAGE_POLICY_REASON_LIMIT}
                placeholder={t("ptWage.audit")}
                className="mt-1 bg-background border-input text-foreground"
              />
              <div className="mt-1 text-right text-xs text-foreground/80">{reason.length}/{PT_WAGE_POLICY_REASON_LIMIT}</div>
            </div>
            <label className="flex items-start gap-2 text-sm text-foreground cursor-pointer">
              <Checkbox
                checked={acknowledged}
                onCheckedChange={(checked) => setAcknowledged(checked === true)}
                className="mt-0.5"
              />
              <span>
                {nextEnabled
                  ? t("ptWage.onAllAck")
                  : t("ptWage.offAllAck")}
              </span>
            </label>
          </div>

          <DialogFooter className="gap-2 [&_button]:h-auto [&_button]:min-h-11 [&_button]:whitespace-normal">
            <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>{t("ptWage.cancel")}</Button>
            <Button
              className={nextEnabled ? "bg-emerald-600 hover:bg-emerald-500 text-white" : "bg-amber-600 hover:bg-amber-500 text-white"}
              onClick={submit}
              disabled={saving || !acknowledged || !reason.trim()}
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin mr-1" />}
              {nextEnabled ? t("ptWage.onAllConfirm") : t("ptWage.offAllConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
