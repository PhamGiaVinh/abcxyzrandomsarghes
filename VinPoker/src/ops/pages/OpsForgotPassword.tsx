import { useTranslation } from "react-i18next";
import { OpsAccessPanel } from "./OpsAccessPanel";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSupabaseClient } from "@/integrations/supabase/SupabaseClientContext";

export default function OpsForgotPassword() {
  const { t } = useTranslation();
  const client = useSupabaseClient();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    await client.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/ops/auth/callback?next=${encodeURIComponent("/ops/account?mode=reset-password")}`,
    });
    setBusy(false);
    // Do not reveal whether an email exists.
    setSent(true);
  };

  return (
    <OpsAccessPanel>
      <h1 className="text-2xl font-semibold leading-tight">{t("opsAccess.recover")}</h1>
      <p className="mt-2 text-sm leading-6 text-[color:var(--ops-muted)]">{t("opsAccess.hint")}</p>
      <div className="mt-6">
        {sent ? (
          <div className="space-y-4">
            <p role="status" className="text-sm text-[color:var(--ops-muted)]">{t("opsAccess.sent")}</p>
            <Button asChild className="min-h-11 h-auto w-full whitespace-normal"><Link to="/ops/login">{t("opsAccess.back")}</Link></Button>
          </div>
        ) : (
          <form className="space-y-4" onSubmit={submit}>
            <div className="space-y-2">
              <Label htmlFor="ops-recovery-email">{t("auth.email")}</Label>
              <Input
                id="ops-recovery-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
                className="min-h-11 border-[color:var(--ops-line-strong)] bg-[var(--ops-bg)] text-base text-[color:var(--ops-text)]"
              />
            </div>
            <Button className="min-h-11 h-auto w-full whitespace-normal" type="submit" disabled={busy}>{t("opsAccess.send")}</Button>
            <Button asChild variant="ghost" className="min-h-11 h-auto w-full whitespace-normal"><Link to="/ops/login">{t("common.cancel")}</Link></Button>
          </form>
        )}
      </div>
    </OpsAccessPanel>
  );
}
