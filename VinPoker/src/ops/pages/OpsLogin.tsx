import { useTranslation } from "react-i18next";
import { OpsAccessPanel } from "./OpsAccessPanel";
import { useEffect } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useOpsAuth } from "@/ops/auth/OpsAuthProvider";
import {
  playerLoginUrlForOpsTarget,
  safeOpsDocumentTarget,
} from "@/ops/auth/opsSharedSessionNavigation";

export default function OpsLogin() {
  const { t } = useTranslation();
  const { user, loading } = useOpsAuth();
  const location = useLocation();
  const state = location.state as { from?: unknown } | null;
  const target = safeOpsDocumentTarget(state?.from) ?? "/ops";
  const playerLoginUrl = playerLoginUrlForOpsTarget(target);

  useEffect(() => {
    if (!loading && !user) window.location.replace(playerLoginUrl);
  }, [loading, playerLoginUrl, user]);

  if (!loading && user) return <Navigate to={target} replace />;

  return (
    <OpsAccessPanel>
      <div className="text-center" role="status">
        <Loader2 className="mx-auto h-5 w-5 shrink-0 motion-safe:animate-spin text-[color:var(--ops-neon)]" />
        <h1 className="mt-4 text-xl font-semibold">{t("opsAccess.open")}</h1>
        <p className="mt-2 text-sm leading-6 text-[color:var(--ops-muted)]">
          {t("opsAccess.note")}
        </p>
        <a
          className="mt-5 inline-flex min-h-11 items-center justify-center rounded-md bg-[var(--ops-neon)] px-4 py-2 text-sm font-semibold text-[color:var(--ops-neon-ink)]"
          href={playerLoginUrl}
        >
          {t("opsAccess.login")}
        </a>
      </div>
    </OpsAccessPanel>
  );
}
